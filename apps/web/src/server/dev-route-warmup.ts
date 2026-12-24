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
  '/interview',
  '/tasks',
  '/sources',
  '/my',
  '/settings',
  '/extensions',
  '/interview/experiences',
  '/interview/research',
  '/jobs/[id]',
] as const;

// AI 首次切换和打开提示词共用这个开发预热阶段。OPTIONS 不装配业务运行时、不读取正文。
const interviewHandlerPaths = [
  '/api/ai/sessions/_warmup',
  '/api/ai/prompts',
  '/api/ai/sessions',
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

/** 在本机逐个编译页面并加载常用处理器。任何预热失败都不阻塞开发服务。 */
export async function warmDevelopmentRoutes(): Promise<void> {
  try {
    const { host, port } = resolveWebServerConfig();
    const origin = `http://${host === '::1' ? '[::1]' : host}:${String(port)}`;
    // 多页共用的 Logo 会成批占用同源连接，优先加载这个处理器，不等最后一个菜单编译完。
    await warmHandler(origin, '/plugin-media/_warmup');
    // 1、串行提交，让前台导航与热更新最多只和一个后台编译竞争。
    for (const routeSpecifier of routeSpecifiers) {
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
      // 2、Next 以 SSE 返回单个 JSON-RPC 结果，读取完成后再编译下一个入口。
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
      // 2.a、在面试入口后准备最先会点到的接口，避免等到其他菜单都编译后才处理。
      if (routeSpecifier === '/interview') {
        for (const path of interviewHandlerPaths) await warmHandler(origin, path);
      }
    }
    // 3、仅编译 API 仍会把模块的第一次加载留给用户点击，由框架的 OPTIONS 完成该步骤。
    for (const path of handlerPaths) await warmHandler(origin, path);
    // 4、只为宿主已初始化的库执行验证过的只读职位入口，不遍历菜单、详情或用户筛选。
    if (process.env.JOBHUNTER_INITIALIZED_SOURCE_ROOT) {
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
    console.info(`[Web] 开发路由预热完成（${String(routeSpecifiers.length)} 个页面）`);
  } catch (error) {
    console.warn('[Web] 开发路由预热中断，后续访问将按需加载', error);
  }
}
