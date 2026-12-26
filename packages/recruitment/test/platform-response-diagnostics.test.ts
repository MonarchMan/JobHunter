import { randomUUID } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  truncate,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import {
  associateBrowserFailure,
  clearPlatformResponse,
  discardPlatformResponse,
  platformResponseText,
  withPlatformResponseDiagnostics,
} from '../src/platform/application/response-diagnostics.js';
import { writePlatformResponseLog } from '../src/platform/persistence/response-log.js';

it('HTML 失败仅保留安全摘要，成功时不写日志', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'platform-response-'));
  const directory = path.join(root, 'logs', 'platform-responses');
  const body = '<html>\n<script>window.data={"lid":"private-link"}</script>\n</html>';
  const failure = new Error('upstream failure');
  const write = vi.fn(writePlatformResponseLog.bind(null, root, 'fixture-task', 'liepin'));
  try {
    await withPlatformResponseDiagnostics(async () => {
      await discardPlatformResponse(new Response('success'), new AbortController().signal);
    }, write);
    expect(write).not.toHaveBeenCalled();
    await expect(
      withPlatformResponseDiagnostics(async () => {
        await discardPlatformResponse(
          new Response(body, { status: 403, headers: { 'set-cookie': 'private=fixture' } }),
          new AbortController().signal,
        );
        throw failure;
      }, write),
    ).rejects.toBe(failure);
    const [file] = await readdir(directory);
    expect(file).toBeDefined();
    const entry = await readFile(path.join(directory, file ?? ''), 'utf8');
    expect(JSON.parse(entry)).toMatchObject({ taskId: 'fixture-task', status: 403 });
    const record = JSON.parse(entry) as { body: string };
    expect(JSON.parse(record.body)).toMatchObject({ kind: 'html', bytes: Buffer.byteLength(body) });
    expect(entry).not.toContain('private-link');
    expect(entry).not.toContain('private=fixture');
    if (process.platform !== 'win32') {
      expect((await stat(path.join(directory, file ?? ''))).mode & 0o077).toBe(0);
      expect((await stat(directory)).mode & 0o077).toBe(0);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('结构化响应保留业务字段及层次，嵌套私有字段和联系方式不落盘', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'platform-response-'));
  const directory = path.join(root, 'logs', 'platform-responses');
  const body = JSON.stringify({
    code: 37,
    data: {
      list: [
        {
          jobId: '10001',
          title: '算法工程师',
          securityId: 'private-credential',
          lid: 'private-link',
          url: 'https://example.com/job?key=private-url',
          'Set-Cookie': ['sid=private-cookie'],
          access_token: { title: 'private-token' },
          mobile: 13800000000,
          companyName: '138-0000-0000',
          message: '{"secret":"private-message"}',
        },
      ],
    },
  });
  try {
    const diagnostic = {
      status: 200,
      body,
      stage: 'detail' as const,
      batchNumber: 3,
      requestNumber: 9,
      headers: { cookie: 'private-cookie' },
    };
    await writePlatformResponseLog(root, 'fixture-task', 'boss', diagnostic);
    const [file] = await readdir(directory);
    const entry = await readFile(path.join(directory, file ?? ''), 'utf8');
    const record = JSON.parse(entry) as { body: string };
    expect(record).toMatchObject({ stage: 'detail', batchNumber: 3, requestNumber: 9 });
    expect(JSON.parse(record.body)).toMatchObject({
      code: 37,
      data: { list: [{ jobId: '10001', title: '算法工程师', securityId: '[REDACTED]' }] },
    });
    expect(entry).not.toMatch(/private-|138-?0000/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('只按期限、文件数及字节预算回收新格式诊断', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'platform-response-'));
  const directory = path.join(root, 'logs', 'platform-responses');
  const filename = (): string => `platform-failure-${randomUUID()}.json`;
  const write = writePlatformResponseLog.bind(null, root, 'fixture-task', 'boss');
  const expired = filename();
  const oldFormat = `${randomUUID()}.json`;
  const oversized = filename();
  try {
    await mkdir(directory, { recursive: true });
    for (const name of [expired, oldFormat, 'platform-failure-other.json']) {
      const file = path.join(directory, name);
      await writeFile(file, 'fixture');
      const date = new Date(Date.now() - 8 * 86_400_000);
      await utimes(file, date, date);
    }
    await write({ status: 502, body: 'private-error' });
    expect(await readdir(directory)).not.toContain(expired);
    const large = path.join(directory, oversized);
    await writeFile(large, '');
    await truncate(large, 50 * 1024 * 1024);
    const date = new Date(Date.now() - 60_000);
    await utimes(large, date, date);
    await write({ status: 502, body: '{"title":"private-invalid"' });
    const remaining = await readdir(directory);
    expect(remaining).not.toContain(oversized);
    for (const file of remaining) {
      expect(await readFile(path.join(directory, file), 'utf8')).not.toContain('private-');
    }
    for (let i = 0; i < 100; i++) await writeFile(path.join(directory, filename()), 'fixture');
    await write({ status: 502, body: 'private-error' });
    const files = await readdir(directory);
    expect(files).toHaveLength(102);
    expect(files).toContain(oldFormat);
    expect(files).toContain('platform-failure-other.json');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('不误记上一条正文，并保留作用域外浏览器产生的失败正文', async () => {
  const write = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const browserFailure = new Error('browser failure');
  associateBrowserFailure(browserFailure, 200, '{"code":37}');
  const networkFailure = new Error('no response');
  await expect(
    withPlatformResponseDiagnostics(() => {
      platformResponseText(new Response(), [Buffer.from('previous successful body')]);
      clearPlatformResponse();
      return Promise.reject(networkFailure);
    }, write),
  ).rejects.toBe(networkFailure);
  expect(write).not.toHaveBeenCalled();
  await expect(
    withPlatformResponseDiagnostics(() => Promise.reject(browserFailure), write),
  ).rejects.toBe(browserFailure);
  expect(write).toHaveBeenCalledWith({ status: 200, body: '{"code":37}' });
});
