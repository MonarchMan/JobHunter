import { mkdtemp, mkdir, writeFile, rm, symlink, readdir, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi, onTestFinished } from 'vitest';
import { queryLogFiles } from '../src/logging/index.js';
import { randomUUID } from 'node:crypto';
import { pruneWebLogs } from '../src/logging/web-retention.js';

/** 日志查询和轮转只读写各自的临时目录。 */
async function logDirectory(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'jh-logs-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  return root;
}

describe('bounded diagnostic timeline', () => {
  it('keeps envelope fields when re-redaction trims a wide record', async () => {
    const root = await logDirectory();
    await mkdir(join(root, 'logs'));
    const envelope = {
      time: new Date().toISOString(),
      level: 50,
      event: 'task.failed',
      component: 'host',
      taskId: 'a',
    };
    await writeFile(
      join(root, 'logs/jobhunter.log'),
      JSON.stringify({
        ...Object.fromEntries(Array.from({ length: 40 }, (_, i) => ['field' + String(i), i])),
        ...envelope,
      }),
    );
    const result = await queryLogFiles(root, { taskId: 'a' });
    expect(result.truncated).toBe(true);
    expect(result.events[0]).toMatchObject(envelope);
  });
  it('merges rotated and web logs, filters identities and redacts exported records', async () => {
    const root = await logDirectory();
    await mkdir(join(root, 'logs'));
    const row = (time: string, taskId: string): string =>
      JSON.stringify({ time, taskId, event: 'fixture', token: 'private', level: 30 });
    await writeFile(
      join(root, 'logs/jobhunter.log.1'),
      `${row('2026-11-10T01:00:00Z', 'a')}\ninvalid\n`,
    );
    await writeFile(join(root, 'logs/jobhunter.log'), `${row('2026-11-10T03:00:00Z', 'b')}\n`);
    await writeFile(join(root, 'logs/web-123-abcd.log'), `${row('2026-11-10T02:00:00Z', 'a')}\n`);
    await writeFile(join(root, 'private.txt'), row('2026-11-10T04:00:00Z', 'a'));
    // Windows 普通用户可创建目录 junction；其他平台验证文件符号链接，均不得作为日志读取。
    await symlink(
      process.platform === 'win32' ? root : join(root, 'private.txt'),
      join(root, 'logs/jobhunter.log.2'),
      process.platform === 'win32' ? 'junction' : 'file',
    );
    const result = await queryLogFiles(root, { taskId: 'a' });
    expect(result.events.map((event) => event.time)).toEqual([
      '2026-11-10T01:00:00Z',
      '2026-11-10T02:00:00Z',
    ]);
    expect(JSON.stringify(result)).not.toContain('private');
    expect(result.skippedLines).toBe(1);
    const limited = await queryLogFiles(root, { limit: 1 });
    expect(limited.events).toHaveLength(1);
    expect(limited.truncated).toBe(true);
    await expect(queryLogFiles(root, { limit: 1001 })).rejects.toThrow();
  });
});

it('expires only inactive Web logs and counts live files against the size budget', async () => {
  const root = await logDirectory();
  const probe = vi.spyOn(process, 'kill').mockImplementation((pid) => {
    if (pid === 123) throw Object.assign(new Error('gone'), { code: 'ESRCH' });
    if (pid === 456) throw Object.assign(new Error('unknown'), { code: 'EPERM' });
    return true;
  });
  try {
    const old = `web-123-${randomUUID()}.log.1`;
    const live = `web-789-${randomUUID()}.log`;
    const unknown = `web-456-${randomUUID()}.log`;
    const recent = `web-123-${randomUUID()}.log`;
    const keep = [live, unknown, 'jobhunter.log', 'web-123-other.log'];
    for (const name of [...keep, old, recent]) {
      await writeFile(join(root, name), '1234');
      if (name !== recent) await utimes(join(root, name), 1, 1);
    }
    await pruneWebLogs(root);
    expect((await readdir(root)).sort()).toEqual([...keep, recent].sort());
    await pruneWebLogs(root, 8);
    expect((await readdir(root)).sort()).toEqual(keep.sort());
  } finally {
    probe.mockRestore();
  }
});
