import { channel } from 'node:diagnostics_channel';
import { IncomingMessage } from 'node:http';
import { z } from 'zod';
import { resolveWebServerConfig } from './host.js';

const toolReply = z.object({
  result: z.object({
    isError: z.literal(false).optional(),
    content: z.tuple([z.object({ text: z.string() })]),
  }),
});
const compileResult = z.object({
  routeSpecifier: z.string(),
  issues: z.array(z.object({ severity: z.string() })),
});

// 同一路由的筛选与页签共用编译结果。动态入口只传模板，无需查询职位或任务 ID。
const routeSpecifiers = [
  '/',
  '/jobs',
  '/tasks',
  '/sources',
  '/my',
  '/settings',
  '/extensions',
  '/interview/experiences',
  '/interview/research',
  '/jobs/[id]',
] as const;

// 这些处理器由 Next 自动响应 OPTIONS，首次加载模块时不读取任何记录，也不签发令牌。
const handlerPaths = [
  '/api/tasks/_warmup',
  '/api/agent-runs/_warmup',
  '/api/platforms/_warmup',
  '/api/csrf',
] as const;

/** 可选处理器独立预热；单个 OPTIONS 失败不跳过其他处理器及只读页面。 */
async function warmHandler(origin: string, path: string): Promise<void> {
  try {
    const response = await fetch(`${origin}${path}`, {
      method: 'OPTIONS',
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status !== 204) {
      await response.body?.cancel();
      throw new Error(`HTTP ${String(response.status)}`);
    }
  } catch (error) {
    console.warn(`[Web] OPTIONS ${path} 未预热，继续处理其他入口`, error);
  }
}

/** 仅提交页面编译，确认回执属于请求的路由且没有编译错误。 */
async function compilePage(origin: string, routeSpecifier: string): Promise<void> {
  const response = await fetch(`${origin}/_next/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'compile_route', arguments: { routeSpecifier } },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  // Next 以 SSE 返回单个 JSON-RPC 结果，读取完成后再编译下一个入口。
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  const data = (await response.text()).split('\n').find((line) => line.startsWith('data:'));
  const reply = data && toolReply.safeParse(JSON.parse(data.slice(5)));
  if (!reply || !reply.success) throw new Error(`编译器未能处理 ${routeSpecifier}`);
  const compiled = compileResult.parse(JSON.parse(reply.data.result.content[0].text));
  if (
    compiled.routeSpecifier !== routeSpecifier ||
    compiled.issues.some(({ severity }) => ['bug', 'fatal', 'error'].includes(severity))
  )
    throw new Error(`预编译 ${routeSpecifier} 失败，请查看 Next 编译错误`);
}

/** 在本机逐个编译页面并加载常用处理器。任何预热失败都不阻塞开发服务。 */
export async function warmDevelopmentRoutes(): Promise<void> {
  // 只在预热期间观察对话请求的完成时间，保留首屏与首次切换必需的编译。
  const responses = channel('http.server.response.finish');
  let resumeAt = 0;
  function observeResponse(event: unknown): void {
    if (!event || typeof event !== 'object' || !('request' in event)) return;
    const { request } = event;
    if (!(request instanceof IncomingMessage) || request.method === 'OPTIONS') return;
    if (/^\/(?:interview(?:[/?]|$)|api\/ai\/)/u.test(request.url ?? ''))
      resumeAt = Date.now() + 3_000;
  }
  /** 频繁刷新时仅暂缓下一项，避免轮询导致其他页面永久无法预热。 */
  async function waitForIdle(): Promise<void> {
    const deadline = Date.now() + 30_000;
    for (;;) {
      const remaining = Math.min(resumeAt, deadline) - Date.now();
      if (remaining <= 0) return;
      await new Promise<void>((resolve) => setTimeout(resolve, remaining));
    }
  }
  responses.subscribe(observeResponse);
  try {
    const { host, port } = resolveWebServerConfig();
    const origin = `http://${host === '::1' ? '[::1]' : host}:${String(port)}`;
    // 1、立即编译对话页，详情稍后加入。两项均收尾后再处理其他入口。
    const detail = new Promise<void>((resolve) => setTimeout(resolve, 1_500)).then(() =>
      warmHandler(origin, '/api/ai/sessions/_warmup'),
    );
    try {
      await compilePage(origin, '/interview');
    } finally {
      await detail;
    }
    // 2、先准备提示词，图片、列表和其他菜单在对话空闲时逐个加载。
    await warmHandler(origin, '/api/ai/prompts');
    for (const path of ['/plugin-media/_warmup', '/api/ai/sessions']) {
      await waitForIdle();
      await warmHandler(origin, path);
    }
    for (const routeSpecifier of routeSpecifiers) {
      await waitForIdle();
      await compilePage(origin, routeSpecifier);
    }
    // 3、仅编译 API 仍会把模块的第一次加载留给用户点击，由框架的 OPTIONS 完成该步骤。
    for (const path of handlerPaths) {
      await waitForIdle();
      await warmHandler(origin, path);
    }
    // 4、只为宿主已初始化的库执行验证过的只读职位入口，不遍历菜单、详情或用户筛选。
    if (process.env.JOBHUNTER_INITIALIZED_SOURCE_ROOT) {
      await waitForIdle();
      const page = await fetch(`${origin}/jobs`, {
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
      });
      if (!page.ok || !page.body) {
        await page.body?.cancel();
        throw new Error(`GET /jobs HTTP ${String(page.status)}`);
      }
      // 响应头可能只有外壳；消费完整流但不解析、记录或缓存用户的职位数据。
      await page.body.pipeTo(new WritableStream<Uint8Array>());
    }
    console.info(`[Web] 开发路由预热完成（${String(routeSpecifiers.length + 1)} 个页面）`);
  } catch (error) {
    console.warn('[Web] 开发路由预热中断，后续访问将按需加载', error);
  } finally {
    responses.unsubscribe(observeResponse);
  }
}
