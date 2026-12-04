import { expect, it, vi } from 'vitest';
import { getSharedWebRuntime, getWebQueries } from '../src/server/web-queries.js';

const probes = vi.hoisted(() => ({
  read: { webJobs: { list: vi.fn() } },
  loadBase: vi.fn(),
  loadFullModule: vi.fn(),
  complete: vi.fn(),
}));
vi.mock('../src/server/query-runtime.js', () => ({ loadQueryRuntime: probes.loadBase }));
vi.mock('../src/server/container.js', () => {
  probes.loadFullModule();
  return { completeWebContainer: probes.complete };
});

it('同库宿主的并发查询不求值写模块，首次完整装配只扩展一次原查询实例', async () => {
  const base = { options: { sourcesInitializedByHost: true }, services: probes.read };
  probes.loadBase.mockResolvedValue(base);
  const [queries, runtime] = await Promise.all([getWebQueries(), getSharedWebRuntime()]);
  expect(queries).toBe(probes.read);
  expect(probes.loadBase).toHaveBeenCalledOnce();
  expect(probes.loadFullModule).not.toHaveBeenCalled();
  await Promise.all([runtime.complete(), runtime.complete()]);
  expect(probes.complete).toHaveBeenCalledExactlyOnceWith(base);
});
