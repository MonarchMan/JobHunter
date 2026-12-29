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

// 同档先编译页面，再加载关联入口。筛选与页签共用路由，避免重复编译。
const highestPages = ['/jobs', '/tasks', '/interview'] as const;
const highPages = [
  '/my',
  '/sources',
  '/interview/experiences',
  '/interview/research',
  '/',
] as const;
const normalPages = ['/settings', '/extensions'] as const;

/** 只消费默认列表完整响应，不保留职位数据。失败时仍继续准备简历与其他入口。 */
async function warmJobList(origin: string): Promise<void> {
  try {
    const page = await fetch(`${origin}/jobs`, {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    if (!page.ok || !page.body) {
      await page.body?.cancel();
      throw new Error(`GET /jobs HTTP ${String(page.status)}`);
    }
    // 响应头可能只有外壳，必须等到列表查询结束。
    await page.body.pipeTo(new WritableStream<Uint8Array>());
  } catch (error) {
    console.warn('[Web] 职位列表未预热，继续处理其他入口', error);
  }
}

/** 页面用 HEAD 加载外壳，接口由 Next 自动响应 OPTIONS。单项失败不阻塞其余入口。 */
async function warmHandler(
  origin: string,
  path: string,
  method: 'HEAD' | 'OPTIONS' = 'OPTIONS',
): Promise<void> {
  try {
    const response = await fetch(`${origin}${path}`, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status !== (method === 'HEAD' ? 200 : 204)) {
      await response.body?.cancel();
      throw new Error(`HTTP ${String(response.status)}`);
    }
  } catch (error) {
    console.warn(`[Web] ${method} ${path} 未预热，继续处理其他入口`, error);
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
  // 只记录各档前台活动的让行截止时间，不保存请求地址或参数。
  const responses = channel('http.server.response.finish');
  let highestResumeAt = 0;
  let highResumeAt = 0;

  /** 浏览器导航按目标页分档。后台 HEAD、OPTIONS、宿主读取列表和任务轮询不影响预热。 */
  function observeResponse(event: unknown): void {
    if (!event || typeof event !== 'object' || !('request' in event)) return;
    const { request } = event;
    if (!(request instanceof IncomingMessage)) return;
    if (request.method === 'OPTIONS' || request.method === 'HEAD') return;
    const pathname = request.url?.split('?', 1)[0] ?? '/';
    const path = pathname.length > 1 ? pathname.replace(/\/$/u, '') : pathname;
    const navigation =
      request.headers.rsc === '1' || request.headers['sec-fetch-dest'] === 'document';
    const conversation = path === '/interview' || path.startsWith('/api/ai/');
    if (!navigation && !conversation) return;

    // 对话与两个面经页签分属不同档，不能按 /interview 前缀合并。
    if (
      highestPages.some((page) => page === path) ||
      path.startsWith('/jobs/') ||
      path.startsWith('/agent-runs/') ||
      conversation
    ) {
      highestResumeAt = Date.now() + 3_000;
    } else if (!normalPages.some((page) => page === path)) {
      highResumeAt = Date.now() + 3_000;
    }
  }

  /** 只为更高档的前台活动让行，持续操作时每项最多推迟三十秒。 */
  async function waitForIdle(priority: 'high' | 'normal'): Promise<void> {
    const deadline = Date.now() + 30_000;
    for (;;) {
      const resumeAt =
        priority === 'normal' ? Math.max(highestResumeAt, highResumeAt) : highestResumeAt;
      const remaining = Math.min(resumeAt, deadline) - Date.now();
      if (remaining <= 0) return;
      await new Promise<void>((resolve) => setTimeout(resolve, remaining));
    }
  }
  responses.subscribe(observeResponse);
  try {
    const { host, port } = resolveWebServerConfig();
    const origin = `http://${host === '::1' ? '[::1]' : host}:${String(port)}`;
    const initialized = Boolean(process.env.JOBHUNTER_INITIALIZED_SOURCE_ROOT);

    // 1、最高档。三个入口连续编译，对话页完成后立即加载会话与提示词接口。
    for (const page of highestPages) await compilePage(origin, page);
    for (const path of [
      '/api/ai/sessions',
      '/api/ai/prompts',
      '/api/ai/sessions/_warmup',
      '/plugin-media/_warmup',
    ]) {
      await warmHandler(origin, path);
    }
    // 1.a、只在宿主已初始化时加载详情外壳并读取默认列表，避免使用真实职位 ID。
    if (initialized) {
      await warmHandler(origin, '/jobs/_warmup', 'HEAD');
      await warmJobList(origin);
    } else {
      await compilePage(origin, '/jobs/[id]');
    }
    // 1.b、任务与 Agent 详情共用任务页入口，OPTIONS 不执行查询或签发令牌。
    for (const path of ['/api/tasks/_warmup', '/api/agent-runs/_warmup', '/api/csrf']) {
      await warmHandler(origin, path);
    }
    if (initialized) await warmHandler(origin, '/agent-runs/_warmup', 'HEAD');

    // 2、高档。优先让各页可访问，随后串行准备导出、来源管理和面经操作。
    for (const page of highPages) {
      await waitForIdle('high');
      await compilePage(origin, page);
    }
    for (const path of ['/api/profile/resume', '/api/platforms/_warmup']) {
      await waitForIdle('high');
      await warmHandler(origin, path);
    }
    if (initialized) {
      // 2.a、草稿仅在用户点击导出后创建或恢复。
      await waitForIdle('high');
      await warmHandler(origin, '/api/resume-drafts');
      await waitForIdle('high');
      await warmHandler(origin, '/resume-studio/_warmup', 'HEAD');
      await waitForIdle('high');
      await warmHandler(origin, '/api/resume-drafts/_warmup');
      // 2.b、面经和独立资料入口只加载代码，不读取用户记录。
      for (const path of ['/api/interview/experiences/online', '/api/interview/research']) {
        await waitForIdle('high');
        await warmHandler(origin, path);
      }
      for (const path of ['/interview/experiences', '/interview/research']) {
        await waitForIdle('high');
        await warmHandler(origin, `${path}/_warmup`, 'HEAD');
      }
      for (const route of ['/profile', '/applications']) {
        await waitForIdle('high');
        await compilePage(origin, route);
      }
    }

    // 3、普通档。设置和扩展只在前两档准备完成后编译。
    for (const page of normalPages) {
      await waitForIdle('normal');
      await compilePage(origin, page);
    }
    console.info('[Web] 开发路由预热完成');
  } catch (error) {
    console.warn('[Web] 开发路由预热中断，后续访问将按需加载', error);
  } finally {
    responses.unsubscribe(observeResponse);
  }
}
