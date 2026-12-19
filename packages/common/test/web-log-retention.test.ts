import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { pruneWebLogs } from '../src/logging/web-retention.js';

it('expires only inactive Web logs and counts live files against the size budget', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jh-retention-'));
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
    await rm(root, { recursive: true, force: true });
  }
});
