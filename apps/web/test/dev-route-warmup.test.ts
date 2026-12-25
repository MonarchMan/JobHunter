import { channel } from 'node:diagnostics_channel';
import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { afterEach, expect, it, vi } from 'vitest';
import { warmDevelopmentRoutes } from '../src/server/dev-route-warmup.js';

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

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 只推进启动让行计时，后续请求仍由真实 Promise 串行驱动。 */
function startWarmup(): Promise<void> {
  const warming = warmDevelopmentRoutes();
  vi.advanceTimersByTime(2_000);
  return warming;
}

it('优先编译对话页，稍后准备详情，两者完成后再准备其他入口', async () => {
  const compiled = Promise.withResolvers<undefined>();
  warmupFixture(() => new Response('ok'), undefined, compiled.promise);
  const warming = warmDevelopmentRoutes();
  await vi.advanceTimersByTimeAsync(1_499);
  expect(fetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetch).toHaveBeenCalledTimes(2);
  compiled.resolve(undefined);
  await warming;

  const entries = vi.mocked(fetch).mock.calls.map(([url, init]) => {
    const requestUrl = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
    const path = new URL(requestUrl).pathname;
    if (path !== '/_next/mcp') return path;
    if (typeof init?.body !== 'string') throw new Error('预期 JSON 编译请求');
    const request = JSON.parse(init.body) as {
      params: { arguments: { routeSpecifier: string } };
    };
    return request.params.arguments.routeSpecifier;
  });
  expect(entries.slice(0, 7)).toEqual([
    '/interview',
    '/api/ai/sessions',
    '/api/ai/prompts',
    '/plugin-media/_warmup',
    '/api/ai/sessions/_warmup',
    '/',
    '/jobs',
  ]);
  expect(entries.filter((entry) => entry.startsWith('/api/ai/'))).toHaveLength(3);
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
  expect(fetch).toHaveBeenCalledTimes(3);
  request.url = '/api/ai/sessions/example';
  responses.publish({ request });
  await vi.advanceTimersByTimeAsync(2_999);
  expect(fetch).toHaveBeenCalledTimes(3);
  request.method = 'OPTIONS';
  responses.publish({ request });
  await vi.advanceTimersByTimeAsync(1);
  await warming;
  expect(fetch).toHaveBeenCalledTimes(20);
  expect(responses.hasSubscribers).toBe(subscribed);
});

it('对话页编译失败时等待详情收尾，解除监听并停止其他预热', async () => {
  const compiled = Promise.withResolvers<undefined>();
  warmupFixture(() => new Response('ok'), undefined, compiled.promise);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const responses = channel('http.server.response.finish');
  const subscribed = responses.hasSubscribers;
  const warming = warmDevelopmentRoutes();
  compiled.reject(new Error('页面编译失败'));
  await vi.advanceTimersByTimeAsync(1_500);
  await warming;
  expect(fetch).toHaveBeenCalledTimes(2);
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
  // 详情在 1.5 秒时完成。每两秒模拟一次对话刷新，保持活跃至第 30 秒。
  for (let i = 0; i < 15; i++) {
    responses.publish({ request });
    await vi.advanceTimersByTimeAsync(2_000);
  }
  responses.publish({ request });
  await vi.advanceTimersByTimeAsync(1_499);
  expect(fetch).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetch).toHaveBeenCalledTimes(4);
  await vi.advanceTimersByTimeAsync(1_500);
  await warming;
});

it('等待唯一只读页面的正文结束，而非收到流式响应头就宣布预热完成', async () => {
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  const reads = warmupFixture(() => new Response(stream.readable));
  const done = vi.fn();
  const warming = startWarmup().then(done);
  await writer.write(new Uint8Array([1]));
  expect(done).not.toHaveBeenCalled();
  await writer.close();
  await warming;
  expect(reads).toEqual(['/jobs']);
});

it('没有宿主数据初始化标记时只编译，不触发独立容器的初始化', async () => {
  const reads = warmupFixture(() => new Response());
  vi.stubEnv('JOBHUNTER_INITIALIZED_SOURCE_ROOT', undefined);
  await startWarmup();
  expect(reads).toEqual([]);
});

it('职位预热失败只报告一次，后续访问仍可按需执行', async () => {
  const reads = warmupFixture(() => new Response(null, { status: 503 }));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await startWarmup();
  expect(reads).toEqual(['/jobs']);
  expect(warn).toHaveBeenCalledOnce();
});

it.each(['/api/ai/sessions/_warmup', '/api/ai/prompts', '/api/tasks/_warmup'])(
  '可选处理器 %s 返回 404 不跳过其余入口和职位首访预热',
  async (unavailable) => {
    const reads = warmupFixture(() => new Response('ok'), unavailable);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await startWarmup();
    expect(warn).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/plugin-media/_warmup'),
      expect.objectContaining({ method: 'OPTIONS' }),
    );
    expect(reads).toEqual(['/jobs']);
  },
);
