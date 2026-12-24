import { afterEach, expect, it, vi } from 'vitest';
import { warmDevelopmentRoutes } from '../src/server/dev-route-warmup.js';

/** 用合成的编译回执代替 Next，仅让指定的职位响应进入真实流读取。 */
function warmupFixture(page: () => Response, unavailableHandler?: string): string[] {
  const reads: string[] = [];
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
        return Promise.resolve(
          new Response(`data: ${JSON.stringify({ result: { content: [{ text }] } })}\n`),
        );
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
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('保留工作台与职位入口的顺序，在其余菜单前加载会话和提示词接口', async () => {
  warmupFixture(() => new Response('ok'));
  await warmDevelopmentRoutes();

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
    '/plugin-media/_warmup',
    '/',
    '/jobs',
    '/interview',
    '/api/ai/sessions/_warmup',
    '/api/ai/prompts',
    '/api/ai/sessions',
  ]);
  expect(entries.filter((entry) => entry.startsWith('/api/ai/'))).toHaveLength(3);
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
});

it('职位预热失败只报告一次，后续访问仍可按需执行', async () => {
  const reads = warmupFixture(() => new Response(null, { status: 503 }));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await warmDevelopmentRoutes();
  expect(reads).toEqual(['/jobs']);
  expect(warn).toHaveBeenCalledOnce();
});

it('可选任务处理器返回 404 不跳过职位首访预热', async () => {
  const reads = warmupFixture(() => new Response('ok'), '/api/tasks/_warmup');
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await warmDevelopmentRoutes();
  expect(warn).toHaveBeenCalledOnce();
  expect(reads).toEqual(['/jobs']);
});
