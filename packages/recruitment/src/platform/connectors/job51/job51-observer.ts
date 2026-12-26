import { z } from 'zod';
import { createHash } from 'node:crypto';
import { PlatformError, platformHttpError } from '@jobhunter/recruitment/platform-contracts';
import { job51ContentTypeError, type Job51HttpSession } from './job51.js';
import { associateBrowserFailure } from '../../application/response-diagnostics.js';

/** 所选页按请求编号配对。浏览器模式只保存页码和地址摘要，HTTP 诊断模式才收集模板。 */
export class Job51RequestObserver {
  #failureRequestId: string | undefined;
  readonly #earlyHeaders = new Map<string, { at: number; headers: Record<string, string> }>();
  readonly #requests = new Map<
    string,
    {
      at: number;
      browser?: { page: number; digest: string };
      http?: { url: string; headers: Record<string, string> };
      extra?: Record<string, string>;
      success?: boolean;
      failure?: { readonly error: PlatformError; readonly status: number };
    }
  >();
  public constructor(
    private readonly sessionId: string,
    private readonly session: Job51HttpSession,
    private readonly readBody?: (requestId: string) => Promise<string | undefined>,
  ) {}

  /** 合并 CDP 请求与额外头事件；同一请求的 Cookie 不混入其他请求。 */
  public accept(input: unknown): void {
    // 1、其他标签页和无关请求一律忽略。
    if (!this.session.active) {
      this.clear();
      return;
    }
    if (
      this.session.browserMode &&
      typeof input === 'object' &&
      input !== null &&
      'method' in input &&
      input.method === 'Network.requestWillBeSentExtraInfo'
    )
      return;
    const event = z
      .object({
        sessionId: z.string().optional(),
        method: z.string(),
        params: z.record(z.string(), z.unknown()),
      })
      .safeParse(input);
    if (!event.success) return;
    const { method, params } = event.data;
    if (method === 'Target.detachedFromTarget' && params.sessionId === this.sessionId) {
      this.session.fail(new PlatformError('session_unavailable'));
      this.clear();
      return;
    }
    if (event.data.sessionId !== this.sessionId) return;
    for (const [id, r] of this.#requests)
      if (Date.now() - r.at > 120_000) this.#requests.delete(id);
    for (const [id, r] of this.#earlyHeaders)
      if (Date.now() - r.at > 10_000) this.#earlyHeaders.delete(id);
    const id = typeof params.requestId === 'string' ? params.requestId : undefined;
    if (!id) return;
    if (this.#failureRequestId !== undefined && this.#failureRequestId !== id) return;
    if (method === 'Network.requestWillBeSent') {
      if (this.#requests.get(id)?.browser) {
        // CDP 跳转复用 requestId，不能拿跳转后的页面代替原列表。
        const redirect = z.object({ status: z.number().int() }).safeParse(params.redirectResponse);
        this.session.fail(
          redirect.success
            ? platformHttpError('access_blocked', redirect.data.status)
            : new PlatformError('parse_changed', null, 'query_changed'),
        );
        this.clear();
        return;
      }
      const early = this.#earlyHeaders.get(id);
      this.#earlyHeaders.delete(id);
      this.#requests.delete(id);
      const parsed = z.object({ url: z.string(), method: z.string() }).safeParse(params.request);
      if (!parsed.success) return;
      const r = parsed.data;
      if (!r.url.startsWith('https://we.51job.com/api/job/search-pc?') || r.method !== 'GET')
        return;
      if (this.session.browserMode) {
        const page = this.session.beginBrowserPage(r.url);
        if (page === undefined) return;
        this.#requests.set(id, {
          at: Date.now(),
          browser: { page, digest: createHash('sha256').update(r.url).digest('hex') },
        });
        return;
      }
      const fields = z
        .object({ headers: z.record(z.string(), z.string()) })
        .safeParse(params.request);
      if (!fields.success) return;
      const oldest = this.#requests.keys().next().value;
      if (this.#requests.size >= 5 && oldest !== undefined) this.#requests.delete(oldest);
      this.#requests.set(id, {
        at: Date.now(),
        http: { url: r.url, headers: fields.data.headers },
        ...(early ? { extra: early.headers } : {}),
      });
    }
    const request = this.#requests.get(id);
    // 2、必须收到本次成功响应和完整实际请求头后才可供 HTTP 使用。
    if (method === 'Network.requestWillBeSentExtraInfo') {
      const headers = z.record(z.string(), z.string()).safeParse(params.headers);
      if (!headers.success) return;
      if (!request) {
        // CDP 不保证附加头在主事件之后到达。短暂保留同标签页的待配对头，不跨请求合并。
        const authority = headers.data[':authority'] ?? headers.data.host;
        const path = headers.data[':path'];
        if (authority && authority !== 'we.51job.com') return;
        if (path && !path.startsWith('/api/job/search-pc?')) return;
        const oldest = this.#earlyHeaders.keys().next().value;
        if (this.#earlyHeaders.size >= 5 && oldest !== undefined) this.#earlyHeaders.delete(oldest);
        this.#earlyHeaders.set(id, { at: Date.now(), headers: headers.data });
        return;
      }
      request.extra = headers.data;
    }
    if (!request) return;
    if (method === 'Network.responseReceived') {
      const response = z
        .object({
          status: z.number().int(),
          mimeType: z.string().optional(),
          url: z.string().optional(),
        })
        .safeParse(params.response);
      if (!response.success) return;
      const { status, mimeType, url } = response.data;
      const error =
        status !== 200
          ? platformHttpError(
              status === 429
                ? 'rate_limited'
                : status === 403
                  ? 'access_blocked'
                  : 'upstream_error',
              status,
            )
          : (request.browser && !/^application\/(?:[\w.-]+\+)?json\b/iu.test(mimeType ?? '')) ||
              /^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(mimeType ?? '')
            ? platformHttpError('parse_changed', status, 'content_type')
            : undefined;
      if (error) {
        // 只从已经发生的本页请求读取失败正文，失败模板不能送入 HTTP。
        if (this.readBody) {
          this.#failureRequestId = id;
          request.failure = { error, status };
        } else {
          this.session.fail(error);
          this.clear();
        }
        return;
      }
      if (
        request.browser &&
        url &&
        createHash('sha256').update(url).digest('hex') !== request.browser.digest
      ) {
        this.session.fail(platformHttpError('parse_changed', status, 'query_changed'));
        this.clear();
        return;
      }
      request.success = true;
    }
    if (method === 'Network.loadingFinished' && request.failure) {
      const { error, status } = request.failure;
      this.#requests.delete(id);
      void this.#finishFailure(id, error, status);
      return;
    }
    if (method === 'Network.loadingFailed') {
      this.session.fail(request.failure?.error ?? new PlatformError('network_error'));
      this.clear();
      return;
    }
    if (method === 'Network.loadingFinished' && request.browser) {
      this.#requests.delete(id);
      if (!request.success) {
        this.session.fail(new PlatformError('parse_changed', null, 'browser_response_unavailable'));
        this.clear();
        return;
      }
      void this.#finishBrowserPage(id, request.browser.page);
    }
    if (request.success && request.extra && request.http) {
      this.session.offer({
        url: request.http.url,
        headers: { ...request.http.headers, ...request.extra },
      });
      this.#requests.delete(id);
    }
  }

  /** 只取已经加载完的官网响应一次，不可读或超限时冻结，不切换到 HTTP 重发。 */
  async #finishBrowserPage(id: string, page: number): Promise<void> {
    try {
      const body = await this.readBody?.(id);
      if (!this.session.active || this.#failureRequestId !== undefined) return;
      if (body === undefined)
        throw platformHttpError('parse_changed', 200, 'browser_response_unavailable');
      this.session.offerBrowserBody(page, body);
    } catch (error) {
      if (!this.session.active || this.#failureRequestId !== undefined) return;
      this.session.fail(
        error instanceof PlatformError
          ? error
          : platformHttpError('parse_changed', 200, 'browser_response_unavailable'),
      );
      this.clear();
    }
  }

  /** 正文读取失败时仍保留官网原来的失败分类。 */
  async #finishFailure(id: string, error: PlatformError, status: number): Promise<void> {
    try {
      const body = await this.readBody?.(id);
      if (body !== undefined) {
        if (error.reason === 'content_type') error = job51ContentTypeError(body);
        associateBrowserFailure(error, status, body);
      }
    } catch {
      // CDP 已释放页面或正文不可用。
    }
    this.session.fail(error);
    this.clear();
  }

  /** 结束监听时清空全部在途认证字段。 */
  public clear(): void {
    this.#failureRequestId = undefined;
    this.#requests.clear();
    this.#earlyHeaders.clear();
  }
}
