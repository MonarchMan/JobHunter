import { afterEach, expect, it, vi } from 'vitest';

const probes = vi.hoisted(() => ({
  read: { webJobs: { list: vi.fn() } },
  loadBase: vi.fn(),
  loadQueries: vi.fn((base: unknown) => base),
  loadQueryModule: vi.fn(),
  loadFullModule: vi.fn(),
  complete: vi.fn(),
  aiWorkspace: vi.fn(),
  loadReplies: vi.fn(),
  createReplies: vi.fn(),
}));
// 这里只隔离查询与写入装配，连接通知由真实数据库集成测试覆盖。
vi.mock('../src/server/revisions.js', () => ({ connectRevisions: vi.fn() }));
vi.mock('../src/server/web-data-runtime.js', () => ({ loadWebDataRuntime: probes.loadBase }));
vi.mock('../src/server/query-runtime.js', () => {
  probes.loadQueryModule();
  return { loadQueryRuntime: probes.loadQueries };
});
vi.mock('../src/server/ai-workspace-runtime.js', () => ({
  createAiWorkspaceRuntime: probes.aiWorkspace,
}));
vi.mock('../src/server/ai-reply-runtime.js', () => {
  probes.loadReplies();
  return { createAiReplyRuntime: probes.createReplies };
});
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
  const { getCompleteWebRuntime, getWebQueries } = await import('../src/server/web-queries.js');
  const { getSharedWebRuntime } = await import('../src/server/shared-web-runtime.js');
  const base = { options: { sourcesInitializedByHost: true }, services: probes.read };
  probes.loadBase.mockResolvedValue(base);
  const [queries, runtime] = await Promise.all([getWebQueries(), getSharedWebRuntime()]);
  expect(queries).toBe(probes.read);
  expect(probes.loadBase).toHaveBeenCalledOnce();
  expect(probes.loadFullModule).not.toHaveBeenCalled();
  const full = { ensureTaskHost: vi.fn().mockResolvedValue(undefined) };
  probes.complete.mockReturnValue(full);
  const { getWebContainer, getWebMutationContainer } = await import('../src/server/container.js');
  // 导入页面入口不应求值写实现，跨分块复用已有容器时也无需重新加载。
  expect(probes.loadFullModule).not.toHaveBeenCalled();
  const containers = await Promise.all([
    getCompleteWebRuntime(runtime),
    getWebContainer(),
    getWebMutationContainer(),
  ]);
  for (const container of containers) expect(container).toBe(full);
  expect(probes.loadQueries).toHaveBeenCalledExactlyOnceWith(base);
  expect(probes.loadFullModule).toHaveBeenCalledOnce();
  expect(probes.complete).toHaveBeenCalledExactlyOnceWith(base);
  expect(full.ensureTaskHost).toHaveBeenCalledOnce();
});

it('AI 首屏和接口不加载招聘查询模块，切到职位后复用原连接', async () => {
  const { currentSessionServices, getSessionServices } =
    await import('../src/server/ai-session-http.js');
  const base = { options: { sourcesInitializedByHost: true }, services: probes.read };
  const workspace = { aiSessions: {}, aiPrompts: {} };
  probes.loadBase.mockResolvedValue(base);
  probes.aiWorkspace.mockReturnValue(workspace);
  expect(currentSessionServices()).toBeUndefined();
  const [page, api] = await Promise.all([getSessionServices(), getSessionServices()]);
  expect(currentSessionServices()).toBe(workspace);
  expect(page).toBe(workspace);
  expect(api).toBe(workspace);
  expect(probes.aiWorkspace).toHaveBeenCalledExactlyOnceWith(base);
  expect(probes.loadQueryModule).not.toHaveBeenCalled();
  const { getWebQueries } = await import('../src/server/web-queries.js');
  expect(await getWebQueries()).toBe(probes.read);
  expect(probes.loadBase).toHaveBeenCalledOnce();
  expect(probes.loadQueries).toHaveBeenCalledExactlyOnceWith(base);
  expect(probes.loadFullModule).not.toHaveBeenCalled();
});

it('会话读取不加载回复执行器，并发写入口只创建一个取消表', async () => {
  const { getSessionServices } = await import('../src/server/ai-session-http.js');
  const { getReplyServices } = await import('../src/server/ai-reply-http.js');
  const base = {};
  const workspace = { aiSessions: {}, aiPrompts: {}, replySlot: {} };
  probes.loadBase.mockResolvedValue(base);
  probes.aiWorkspace.mockReturnValue(workspace);
  probes.createReplies.mockReturnValue({});
  expect(await getSessionServices()).toBe(workspace);
  expect(probes.loadReplies).not.toHaveBeenCalled();
  const [send, cancel] = await Promise.all([getReplyServices(), getReplyServices()]);
  expect(send.aiReplies).toBe(cancel.aiReplies);
  expect(probes.createReplies).toHaveBeenCalledExactlyOnceWith(
    base,
    workspace.aiSessions,
    workspace.aiPrompts,
  );
  expect(probes.loadQueryModule).not.toHaveBeenCalled();
});

it('来源校验失败不销毁已发布的对话连接，重试成功后写容器只接收查询扩展', async () => {
  vi.useFakeTimers();
  const { getSessionServices } = await import('../src/server/ai-session-http.js');
  const { getWebContainer } = await import('../src/server/container.js');
  const base = { database: { close: vi.fn() }, options: { sourcesInitializedByHost: true } };
  const queries = { ...base, services: probes.read };
  probes.loadBase.mockResolvedValue(base);
  probes.aiWorkspace.mockReturnValue({});
  probes.loadQueries
    .mockImplementationOnce(() => {
      throw new Error('来源身份不符');
    })
    .mockReturnValue(queries);
  const workspace = await getSessionServices();
  await expect(getWebContainer()).rejects.toThrow('来源身份不符');
  expect(probes.complete).not.toHaveBeenCalled();
  expect(base.database.close).not.toHaveBeenCalled();
  expect(await getSessionServices()).toBe(workspace);
  vi.advanceTimersByTime(1000);
  await getWebContainer();
  expect(probes.complete).toHaveBeenCalledExactlyOnceWith(queries);
  expect(probes.loadBase).toHaveBeenCalledOnce();
});

it('已初始化宿主首次读取职位详情时复用查询实例，保留画像且不加载写模块', async () => {
  const id = '018f0000-0000-7000-8000-000000000401';
  const profile = '018f0000-0000-7000-8000-000000000602';
  const get = vi.fn().mockReturnValue({ id });
  probes.loadBase.mockResolvedValue({
    options: { sourcesInitializedByHost: true },
    services: { webJobDetails: { get } },
  });
  const { GET } = await import('../app/api/jobs/[id]/route.js');
  const response = await GET(
    new Request(`http://127.0.0.1:3210/api/jobs/${id}?profile=${profile}`),
    {
      params: Promise.resolve({ id }),
    },
  );
  expect(await response.json()).toEqual({ data: { id } });
  expect(get).toHaveBeenCalledExactlyOnceWith(id, profile);
  expect(probes.loadFullModule).not.toHaveBeenCalled();
});

it('平台浏览记录在任务宿主不可用时仍可通过本地写入口保存', async () => {
  probes.loadBase.mockResolvedValue({ options: { sourcesInitializedByHost: true } });
  const touch = vi.fn().mockReturnValue({ updated: true });
  const ensureTaskHost = vi.fn().mockRejectedValue(new Error('Task service: incompatible'));
  probes.complete.mockReturnValue({ services: { platformActivity: { touch } }, ensureTaskHost });
  const { POST } = await import('../app/api/jobs/[id]/view/route.js');
  const id = '018f0000-0000-7000-8000-000000000401';
  const request = new Request(`http://127.0.0.1:3210/api/jobs/${id}/view`, {
    method: 'POST',
    headers: {
      origin: 'http://127.0.0.1:3210',
      cookie: 'jobhunter_csrf=test-token',
      'x-jobhunter-csrf': 'test-token',
    },
  });
  const response = await POST(request, { params: Promise.resolve({ id }) });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ data: { updated: true } });
  expect(touch).toHaveBeenCalledExactlyOnceWith(id);
  expect(ensureTaskHost).not.toHaveBeenCalled();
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

it('独立入口协调失败时保留共享连接，后续查询重试协调', async () => {
  vi.useFakeTimers();
  const { getWebQueries } = await import('../src/server/web-queries.js');
  const base = { options: {}, database: { close: vi.fn() }, services: probes.read };
  probes.loadBase.mockResolvedValue(base);
  probes.complete
    .mockRejectedValueOnce(new Error('初始化失败'))
    .mockReturnValue({ services: probes.read });
  await expect(getWebQueries()).rejects.toThrow('初始化失败');
  expect(base.database.close).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(await getWebQueries()).toBe(probes.read);
  expect(probes.complete).toHaveBeenLastCalledWith(base);
  expect(probes.loadBase).toHaveBeenCalledOnce();
});
