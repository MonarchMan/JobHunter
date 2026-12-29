import { channel } from 'node:diagnostics_channel';
import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { afterEach, expect, it, vi } from 'vitest';
import { warmDevelopmentRoutes } from '../src/server/dev-route-warmup.js';
import { isDevelopmentPlaceholder } from '../src/server/dev-route-placeholder.js';

/** 用合成的编译回执代替 Next，仅让指定的职位响应进入真实流读取。 */
function warmupFixture(
  page: () => Response,
  unavailableHandler?: string,
  pageCompiled?: Promise<void>,
): string[] {
  const reads: string[] = [];
  vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
  vi.stubEnv('JOBHUNTER_INITIALIZED_SOURCE_ROOT', 'isolated-root');
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      if (init.method === 'HEAD') {
        return Promise.resolve(
          new Response(null, { status: path === unavailableHandler ? 503 : 200 }),
        );
      }
      if (init.method === 'OPTIONS') {
        return Promise.resolve(
          new Response(null, { status: path === unavailableHandler ? 404 : 204 }),
        );
      }
      if (path === '/_next/mcp') {
        if (typeof init.body !== 'string') throw new Error('预期 JSON 编译请求');
        const call = JSON.parse(init.body) as {
          params: { arguments: { routeSpecifier: string } };
        };
        const text = JSON.stringify({ ...call.params.arguments, issues: [] });
        const response = new Response(
          `data: ${JSON.stringify({ result: { content: [{ text }] } })}\n`,
        );
        if (call.params.arguments.routeSpecifier === '/interview' && pageCompiled)
          return pageCompiled.then(() => response);
        return Promise.resolve(response);
      }
      reads.push(path);
      expect(init.method ?? 'GET').toBe('GET');
      expect(init.redirect).toBe('error');
      return Promise.resolve(page());
    }),
  );
  return reads;
}

/** 按发送顺序还原页面编译目标和模块加载路径，保留相同路径的编译与读取。 */
function warmupEntries(): string[] {
  return vi.mocked(fetch).mock.calls.map(([url, init]) => {
    const requestUrl = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
    const path = new URL(requestUrl).pathname;
    if (path !== '/_next/mcp') return path;
    if (typeof init?.body !== 'string') throw new Error('预期 JSON 编译请求');
    const request = JSON.parse(init.body) as {
      params: { arguments: { routeSpecifier: string } };
    };
    return request.params.arguments.routeSpecifier;
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('只有开发环境固定占位路径能跳过详情查询', () => {
  vi.stubEnv('NODE_ENV', 'development');
  expect(isDevelopmentPlaceholder('_warmup')).toBe(true);
  expect(isDevelopmentPlaceholder('other')).toBe(false);
  vi.stubEnv('NODE_ENV', 'production');
  expect(isDevelopmentPlaceholder('_warmup')).toBe(false);
});

it('开发宿主预热写入口时仅准备代码，不访问数据库或创建容器', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('JOBHUNTER_INITIALIZED_SOURCE_ROOT', 'isolated-root');
  const completeWebContainer = vi.fn();
  const loadModule = vi.fn(() => ({ completeWebContainer }));
  const getSharedWebRuntime = vi.fn();
  vi.doMock('../src/server/write-runtime.js', loadModule);
  vi.doMock('../src/server/shared-web-runtime.js', () => ({ getSharedWebRuntime }));
  try {
    await import('../src/server/container.js');
    await vi.dynamicImportSettled();
    expect(loadModule).toHaveBeenCalledOnce();
    expect(getSharedWebRuntime).not.toHaveBeenCalled();
    expect(completeWebContainer).not.toHaveBeenCalled();
  } finally {
    vi.doUnmock('../src/server/write-runtime.js');
    vi.doUnmock('../src/server/shared-web-runtime.js');
  }
});

it('同档先编译页面再加载配套入口，最高档、高档、普通档依次完成', async () => {
  const compiled = Promise.withResolvers<undefined>();
  warmupFixture(() => new Response('ok'), undefined, compiled.promise);
  const warming = warmDevelopmentRoutes();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(warmupEntries()).toEqual(['/jobs', '/tasks', '/interview']);
  compiled.resolve(undefined);
  await warming;

  expect(warmupEntries()).toEqual([
    // 1、职位、任务和 AI 对话及其共用依赖。
    '/jobs',
    '/tasks',
    '/interview',
    '/api/ai/sessions',
    '/api/ai/prompts',
    '/api/ai/sessions/_warmup',
    '/plugin-media/_warmup',
    '/jobs/_warmup',
    '/jobs',
    '/api/tasks/_warmup',
    '/api/agent-runs/_warmup',
    '/api/csrf',
    '/agent-runs/_warmup',
    // 2、我的、来源、面经、工作台及其相关操作。
    '/my',
    '/sources',
    '/interview/experiences',
    '/interview/research',
    '/',
    '/api/profile/resume',
    '/api/platforms/_warmup',
    '/api/resume-drafts',
    '/resume-studio/_warmup',
    '/api/resume-drafts/_warmup',
    '/api/interview/experiences/online',
    '/api/interview/research',
    '/interview/experiences/_warmup',
    '/interview/research/_warmup',
    '/profile',
    '/applications',
    // 3、普通档。
    '/settings',
    '/extensions',
  ]);
  expect(fetch).toHaveBeenCalledWith(
    expect.stringMatching(/\/jobs\/_warmup$/u),
    expect.objectContaining({ method: 'HEAD', redirect: 'error' }),
  );
  for (const path of ['/api/interview/experiences/online', '/api/interview/research']) {
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining(path),
      expect.objectContaining({ method: 'OPTIONS', redirect: 'error' }),
    );
  }
});

it('简历制作预热只加载固定路由，不创建、读取或修改任何草稿', async () => {
  const reads = warmupFixture(() => new Response('ok'));
  await warmDevelopmentRoutes();
  const requests = vi.mocked(fetch).mock.calls.map(([url, init]) => {
    const path = new URL(url instanceof Request ? url.url : url).pathname;
    return `${init?.method ?? 'GET'} ${path}`;
  });
  expect(requests.filter((request) => request.includes('/resume-'))).toEqual([
    'OPTIONS /api/resume-drafts',
    'HEAD /resume-studio/_warmup',
    'OPTIONS /api/resume-drafts/_warmup',
  ]);
  expect(reads).toEqual(['/jobs']);
});

it.each([
  ['/jobs/example', 'rsc', '1', '/agent-runs/_warmup'],
  ['/tasks?tab=pricing', 'sec-fetch-dest', 'document', '/agent-runs/_warmup'],
  ['/agent-runs/example', 'rsc', '1', '/agent-runs/_warmup'],
  ['/my', 'sec-fetch-dest', 'document', '/applications'],
  ['/sources', 'rsc', '1', '/applications'],
  ['/interview/experiences', 'rsc', '1', '/applications'],
  ['/interview/research/example', 'rsc', '1', '/applications'],
  ['/', 'sec-fetch-dest', 'document', '/applications'],
])('%s 导航只暂缓较低档，后台请求不延长等待', async (path, header, value, last) => {
  const reads = warmupFixture(() => new Response('ok'));
  const responses = channel('http.server.response.finish');
  const request = new IncomingMessage(new Socket());
  request.method = 'GET';
  request.url = path;
  request.headers[header] = value;
  const warming = warmDevelopmentRoutes();
  responses.publish({ request });
  await vi.advanceTimersByTimeAsync(2_999);
  expect(reads).toEqual(['/jobs']);
  expect(warmupEntries().at(-1)).toBe(last);

  const background = new IncomingMessage(new Socket());
  background.method = 'GET';
  background.url = '/jobs';
  responses.publish({ request: background });
  background.method = 'HEAD';
  background.url = '/interview/experiences/_warmup';
  responses.publish({ request: background });
  await vi.advanceTimersByTimeAsync(1);
  await warming;
  expect(warmupEntries().at(-1)).toBe('/extensions');
});

it.each(['/settings', '/extensions', '/api/tasks/activity'])('%s 不阻塞后台准备', async (path) => {
  warmupFixture(() => new Response('ok'));
  const request = new IncomingMessage(new Socket());
  request.method = 'GET';
  request.url = path;
  if (!path.startsWith('/api/')) request.headers.rsc = '1';
  const warming = warmDevelopmentRoutes();
  channel('http.server.response.finish').publish({ request });
  await vi.advanceTimersByTimeAsync(0);
  expect(warmupEntries().at(-1)).toBe('/extensions');
  await warming;
});

it('对话活跃时推迟无关预热，OPTIONS 不延长等待，结束后解除订阅', async () => {
  warmupFixture(() => new Response('ok'));
  const responses = channel('http.server.response.finish');
  const subscribed = responses.hasSubscribers;
  const warming = warmDevelopmentRoutes();
  const request = new IncomingMessage(new Socket());
  request.method = 'GET';
  request.url = '/interview';
  responses.publish({ request });
  await vi.advanceTimersByTimeAsync(2_000);
  expect(warmupEntries().at(-1)).toBe('/agent-runs/_warmup');
  request.url = '/api/ai/sessions/example';
  responses.publish({ request });
  await vi.advanceTimersByTimeAsync(2_999);
  expect(warmupEntries().at(-1)).toBe('/agent-runs/_warmup');
  request.method = 'OPTIONS';
  responses.publish({ request });
  await vi.advanceTimersByTimeAsync(1);
  await warming;
  expect(fetch).toHaveBeenCalledWith(
    expect.stringContaining('/api/profile/resume'),
    expect.objectContaining({ method: 'OPTIONS' }),
  );
  expect(responses.hasSubscribers).toBe(subscribed);
});

it('对话页编译失败时解除监听并停止后续预热', async () => {
  const compiled = Promise.withResolvers<undefined>();
  warmupFixture(() => new Response('ok'), undefined, compiled.promise);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const responses = channel('http.server.response.finish');
  const subscribed = responses.hasSubscribers;
  const warming = warmDevelopmentRoutes();
  compiled.reject(new Error('页面编译失败'));
  await warming;
  expect(warmupEntries()).toEqual(['/jobs', '/tasks', '/interview']);
  expect(warn).toHaveBeenCalledOnce();
  expect(responses.hasSubscribers).toBe(subscribed);
});

it('对话持续活跃时每个非关键入口最多让行三十秒', async () => {
  warmupFixture(() => new Response('ok'));
  const responses = channel('http.server.response.finish');
  const request = new IncomingMessage(new Socket());
  request.method = 'GET';
  request.url = '/api/ai/sessions/active';
  const warming = warmDevelopmentRoutes();
  // 每两秒模拟一次对话刷新，保持活跃至第 30 秒。
  for (let i = 0; i < 14; i++) {
    responses.publish({ request });
    await vi.advanceTimersByTimeAsync(2_000);
  }
  responses.publish({ request });
  await vi.advanceTimersByTimeAsync(1_999);
  expect(warmupEntries().at(-1)).toBe('/agent-runs/_warmup');
  await vi.advanceTimersByTimeAsync(1);
  expect(warmupEntries().at(-1)).toBe('/my');
  await vi.advanceTimersByTimeAsync(1_000);
  await warming;
});

it('等待唯一只读页面的正文结束，而非收到流式响应头就宣布预热完成', async () => {
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  const reads = warmupFixture(() => new Response(stream.readable));
  const done = vi.fn();
  const warming = warmDevelopmentRoutes().then(done);
  await writer.write(new Uint8Array([1]));
  expect(done).not.toHaveBeenCalled();
  await writer.close();
  await warming;
  expect(reads).toEqual(['/jobs']);
});

it('没有宿主数据初始化标记时只编译，不触发独立容器的初始化', async () => {
  const reads = warmupFixture(() => new Response());
  vi.stubEnv('JOBHUNTER_INITIALIZED_SOURCE_ROOT', undefined);
  await warmDevelopmentRoutes();
  expect(reads).toEqual([]);
  expect(fetch).not.toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ method: 'HEAD' }),
  );
});

it('职位预热失败只报告一次，后续访问仍可按需执行', async () => {
  const reads = warmupFixture(() => new Response(null, { status: 503 }));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await warmDevelopmentRoutes();
  expect(reads).toEqual(['/jobs']);
  expect(warn).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith(
    expect.stringMatching(/\/resume-studio\/_warmup$/u),
    expect.objectContaining({ method: 'HEAD' }),
  );
});

it.each(['/api/ai/sessions/_warmup', '/api/ai/prompts', '/api/tasks/_warmup', '/jobs/_warmup'])(
  '可选入口 %s 预热失败不跳过其余入口和职位首访预热',
  async (unavailable) => {
    const reads = warmupFixture(() => new Response('ok'), unavailable);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await warmDevelopmentRoutes();
    expect(warn).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/plugin-media/_warmup'),
      expect.objectContaining({ method: 'OPTIONS' }),
    );
    expect(reads).toEqual(['/jobs']);
  },
);
