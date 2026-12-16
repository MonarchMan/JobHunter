import { afterEach, expect, it, vi } from 'vitest';

const probes = vi.hoisted(() => ({
  read: { webJobs: { list: vi.fn() } },
  loadBase: vi.fn(),
  loadFullModule: vi.fn(),
  complete: vi.fn(),
}));
// 这里只隔离查询与写入装配，连接通知由真实数据库集成测试覆盖。
vi.mock('../src/server/revisions.js', () => ({ connectRevisions: vi.fn() }));
vi.mock('../src/server/query-runtime.js', () => ({ loadQueryRuntime: probes.loadBase }));
vi.mock('../src/server/write-runtime.js', () => {
  probes.loadFullModule();
  return { completeWebContainer: probes.complete };
});

afterEach(() => {
  vi.useRealTimers();
  vi.resetModules();
  vi.resetAllMocks();
});

it('同库宿主的并发查询不求值写模块，首次完整装配只扩展一次原查询实例', async () => {
  const { getSharedWebRuntime, getWebQueries } = await import('../src/server/web-queries.js');
  const base = { options: { sourcesInitializedByHost: true }, services: probes.read };
  probes.loadBase.mockResolvedValue(base);
  const [queries, runtime] = await Promise.all([getWebQueries(), getSharedWebRuntime()]);
  expect(queries).toBe(probes.read);
  expect(probes.loadBase).toHaveBeenCalledOnce();
  expect(probes.loadFullModule).not.toHaveBeenCalled();
  const full = { ensureTaskHost: vi.fn().mockResolvedValue(undefined) };
  probes.complete.mockReturnValue(full);
  const { getWebContainer, getWebMutationContainer } = await import('../src/server/container.js');
  const containers = await Promise.all([
    runtime.complete(),
    getWebContainer(),
    getWebMutationContainer(),
  ]);
  for (const container of containers) expect(container).toBe(full);
  expect(probes.loadFullModule).toHaveBeenCalledOnce();
  expect(probes.complete).toHaveBeenCalledExactlyOnceWith(base);
  expect(full.ensureTaskHost).toHaveBeenCalledOnce();
});

it('宿主模式扩展失败时保留查询连接，冷却后可在原实例上重试', async () => {
  vi.useFakeTimers();
  const { getWebQueries } = await import('../src/server/web-queries.js');
  const { getWebContainer } = await import('../src/server/container.js');
  const base = {
    options: { sourcesInitializedByHost: true },
    services: probes.read,
    database: { close: vi.fn() },
  };
  probes.loadBase.mockResolvedValue(base);
  const full = { services: probes.read };
  probes.complete.mockRejectedValueOnce(new Error('初始化失败')).mockReturnValue(full);
  await expect(getWebContainer()).rejects.toThrow('初始化失败');
  expect(await getWebQueries()).toBe(probes.read);
  expect(base.database.close).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(await getWebContainer()).toBe(full);
  expect(probes.loadBase).toHaveBeenCalledOnce();
  expect(probes.complete).toHaveBeenLastCalledWith(base);
});

it('独立入口初始化失败时释放未发布的连接，后续查询重新初始化', async () => {
  vi.useFakeTimers();
  const { getWebQueries } = await import('../src/server/web-queries.js');
  const first = { options: {}, database: { close: vi.fn() } };
  const second = { options: {}, database: { close: vi.fn() }, services: probes.read };
  probes.loadBase.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
  probes.complete
    .mockRejectedValueOnce(new Error('初始化失败'))
    .mockReturnValue({ services: probes.read });
  await expect(getWebQueries()).rejects.toThrow('初始化失败');
  expect(first.database.close).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(1000);
  expect(await getWebQueries()).toBe(probes.read);
  expect(probes.complete).toHaveBeenLastCalledWith(second);
  expect(second.database.close).not.toHaveBeenCalled();
});
