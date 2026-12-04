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
  '/interview',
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

/** 仅加载框架处理器，不读取具体图片、任务或令牌。 */
async function warmHandler(origin: string, path: string): Promise<void> {
  const response = await fetch(`${origin}${path}`, {
    method: 'OPTIONS',
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status !== 204) throw new Error(`OPTIONS ${path} HTTP ${String(response.status)}`);
}

/** 在本机逐个编译页面并加载常用处理器。任何预热失败都不阻塞开发服务。 */
export async function warmDevelopmentRoutes(): Promise<void> {
  try {
    const { host, port } = resolveWebServerConfig();
    const origin = `http://${host === '::1' ? '[::1]' : host}:${String(port)}`;
    // 多页共用的 Logo 会成批占用同源连接，优先加载这个处理器，不等最后一个菜单编译完。
    try {
      await warmHandler(origin, '/plugin-media/_warmup');
    } catch (error) {
      console.warn('[Web] 插件图片未预热，继续编译页面', error);
    }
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
    }
    // 3、仅编译 API 仍会把模块的第一次加载留给用户点击，由框架的 OPTIONS 完成该步骤。
    for (const path of handlerPaths) await warmHandler(origin, path);
    console.info(`[Web] 开发路由预热完成（${String(routeSpecifiers.length)} 个页面）`);
  } catch (error) {
    console.warn('[Web] 开发路由预编译中断，后续访问将按需编译', error);
  }
}
