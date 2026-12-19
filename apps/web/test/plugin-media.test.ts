import { createHash } from 'node:crypto';
import type * as Fs from 'node:fs/promises';
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { GET } from '../app/plugin-media/[key]/route.js';
import { getPluginImageHashes, getWebPluginMedia } from '../src/server/plugin-media.js';
import { pluginMediaBatchSize, pluginMediaHashKey } from '../src/shared/plugin-media.js';

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof Fs>();
  return { ...fs, stat: vi.fn(fs.stat) };
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

/** 直接访问 Web 路由，路径和查询参数均不参与本地文件名拼接。 */
function image(key: string, query = ''): Promise<Response> {
  const request = new Request(`http://localhost/plugin-media/${key}?${query}`);
  return GET(request, { params: Promise.resolve({ key }) });
}

it('空请求、未知键及超量请求均不读取文件，多个逻辑键共享同一文件只检查一次', async () => {
  const directory = {
    files: new Map([
      ['company.a', 'a.png'],
      ['industry.a', 'a.png'],
      ['company.b', 'b.png'],
    ]),
    companyLogos: {},
  };
  expect(await (await image(pluginMediaHashKey)).json()).toEqual({});
  const unknown = await image(pluginMediaHashKey, 'key=__proto__&key=../../secret');
  expect(await unknown.json()).toEqual({});
  const excessive = await image(
    pluginMediaHashKey,
    'key=platform.boss&'.repeat(pluginMediaBatchSize + 1),
  );
  expect(excessive.status).toBe(400);
  expect(stat).not.toHaveBeenCalled();
  await getPluginImageHashes(directory, ['company.a', 'company.a', 'industry.a', 'missing']);
  expect(stat).toHaveBeenCalledTimes(1);
  expect(vi.mocked(stat).mock.calls[0]?.[0]).toBe(
    path.join(
      process.env.JOBHUNTER_WORKSPACE_ROOT ?? process.cwd(),
      'packages/recruitment/src/a.png',
    ),
  );
});

it('按需取摘要立即反映同长度覆盖、原子替换、删除及恢复，旧地址不得缓存新内容', async () => {
  const key = 'platform.liepin';
  const file = (await getWebPluginMedia()).files.get(key);
  if (!file) throw new Error('测试需要已登记的猎聘图片');
  const root = await mkdtemp(path.join(tmpdir(), 'jobhunter-media-'));
  vi.stubEnv('JOBHUNTER_WORKSPACE_ROOT', root);
  const filename = path.join(root, 'packages/recruitment/src', file);
  const hashes = async (): Promise<unknown> => {
    const response = await image(pluginMediaHashKey, 'key=' + key);
    expect(response.headers.get('cache-control')).toBe('no-store');
    return response.json();
  };
  const hash = (bytes: string): string => createHash('sha256').update(bytes).digest('hex');
  try {
    await mkdir(path.dirname(filename), { recursive: true });
    await writeFile(filename, 'old');
    expect(await hashes()).toEqual({ [key]: hash('old') });
    await writeFile(filename, 'new');
    expect(await hashes()).toEqual({ [key]: hash('new') });
    const stale = await image(key, 'hash=' + hash('old'));
    expect(stale.status).toBe(404);
    expect(stale.headers.get('cache-control')).toBe('no-store');

    await writeFile(filename + '.tmp', 'updated');
    await rename(filename + '.tmp', filename);
    expect(await hashes()).toEqual({ [key]: hash('updated') });
    const current = await image(key, 'hash=' + hash('updated'));
    expect(await current.text()).toBe('updated');
    expect(current.headers.get('cache-control')).toContain('immutable');
    await rm(filename);
    expect(await hashes()).toEqual({});
    expect((await image(key, 'hash=' + hash('updated'))).status).toBe(404);
    await writeFile(filename, 'restored');
    expect(await hashes()).toEqual({ [key]: hash('restored') });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
