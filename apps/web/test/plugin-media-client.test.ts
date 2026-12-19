import { setImmediate } from 'node:timers/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { pluginImageKey, subscribePluginImage } from '../src/client/plugin-media.js';
import { pluginMediaBatchSize } from '../src/shared/plugin-media.js';

const unsubscribe: (() => void)[] = [];
afterEach(() => {
  for (const stop of unsubscribe.splice(0)) stop();
  vi.unstubAllGlobals();
});

const key = 'company.example';
const logical = '/plugin-media/' + key;
const digest = 'a'.repeat(64);
const hashed = logical + '?hash=' + digest;

it('只查询已挂载的逻辑媒体，合并同屏重复键，分批限制单次查询量', async () => {
  const fetch = vi.fn<(url: string) => Promise<Response>>(() =>
    Promise.resolve(Response.json({ [key]: digest })),
  );
  vi.stubGlobal('fetch', fetch);
  expect(pluginImageKey(logical)).toBe(key);
  for (const src of [
    hashed,
    '/assets/a.png',
    '/plugin-media/../../private',
    '/plugin-media/_hashes',
  ])
    expect(pluginImageKey(src)).toBeUndefined();
  const first = vi.fn();
  const second = vi.fn();
  const cancelled = subscribePluginImage('industry.hidden', vi.fn());
  cancelled();
  unsubscribe.push(subscribePluginImage(key, first), subscribePluginImage(key, second));
  for (let index = 0; index < pluginMediaBatchSize; index++) {
    unsubscribe.push(subscribePluginImage(`company.test-${String(index)}`, vi.fn()));
  }
  await setImmediate();
  expect(first).toHaveBeenCalledWith(hashed);
  expect(second).toHaveBeenCalledWith(hashed);
  expect(fetch).toHaveBeenCalledTimes(2);
  const keys = fetch.mock.calls.flatMap(([url]) => {
    const query = new URL(url, 'http://localhost').searchParams.getAll('key');
    expect(query.length).toBeLessThanOrEqual(pluginMediaBatchSize);
    return query;
  });
  expect(keys).toHaveLength(pluginMediaBatchSize + 1);
  expect(new Set(keys).size).toBe(keys.length);
  expect(keys).not.toContain('industry.hidden');
});

it('常驻订阅存在时，新组件仍能复核同一键的缺失与恢复，并同步更新常驻图片', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ [key]: digest }));
  vi.stubGlobal('fetch', fetch);
  const persistent = vi.fn();
  const reopened = vi.fn();
  unsubscribe.push(subscribePluginImage(key, persistent));
  await setImmediate();
  expect(persistent).toHaveBeenCalledWith(logical);
  unsubscribe.push(subscribePluginImage(key, reopened));
  await setImmediate();
  expect(reopened).toHaveBeenCalledExactlyOnceWith(hashed);
  expect(persistent).toHaveBeenLastCalledWith(hashed);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('离开后重新打开页面时旧请求无法覆盖新图，非法摘要和查询失败不产生重试', async () => {
  const previous = Promise.withResolvers<Response>();
  const fetch = vi
    .fn()
    .mockReturnValueOnce(previous.promise)
    .mockResolvedValueOnce(Response.json({ [key]: digest }))
    .mockResolvedValueOnce(Response.json({ [key]: 'https://example.org/redirect' }))
    .mockRejectedValueOnce(new Error('offline'));
  vi.stubGlobal('fetch', fetch);
  const removed = vi.fn();
  const current = vi.fn();
  const leave = subscribePluginImage(key, removed);
  await setImmediate();
  leave();
  unsubscribe.push(subscribePluginImage(key, current));
  await setImmediate();
  previous.resolve(Response.json({ [key]: 'b'.repeat(64) }));
  await setImmediate();
  expect(removed).not.toHaveBeenCalled();
  expect(current).toHaveBeenCalledExactlyOnceWith(hashed);
  for (let index = 0; index < 2; index++) {
    const fallback = vi.fn();
    unsubscribe.push(subscribePluginImage(key, fallback));
    await setImmediate();
    expect(fallback).toHaveBeenCalledExactlyOnceWith(logical);
  }
  expect(fetch).toHaveBeenCalledTimes(4);
});
