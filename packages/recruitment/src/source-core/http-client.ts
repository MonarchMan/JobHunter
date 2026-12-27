import { SourceError } from './errors.js';
import { withAbort } from './transport.js';
import { validateOfficialUrl } from './url-policy.js';

/** 来源适配器使用的数据结构或契约。 */
export interface SourceRateLimitGate {
  beforeRequest(input: { readonly sourceKey: string; readonly signal: AbortSignal }): Promise<void>;
}

/** 来源适配器使用的数据结构或契约。 */
export interface SourceHttpRequest {
  readonly requestIntervalMs?: number | undefined;
  readonly sourceKey: string;
  readonly requestId: string;
  readonly url: string;
  readonly allowedHosts: readonly string[];
  readonly signal: AbortSignal;
  readonly method?: 'GET' | 'POST';
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly timeoutMs?: number;
  readonly maximumResponseBytes?: number;
  readonly responseType: 'json' | 'text';
  /** 仅在适配器识别特定服务端错误时读取小型 JSON，未命中时仍按 HTTP 状态分类。 */
  readonly acceptServerError?: (status: number, body: unknown) => boolean;
}

/** 来源适配器使用的数据结构或契约。 */
export interface SourceHttpResponse<TBody> {
  readonly status: number;
  readonly url: string;
  readonly headers: Headers;
  readonly body: TBody;
}

/** 来源适配器使用的数据结构或契约。 */
export interface SourceHttpClient {
  request<TBody = unknown>(request: SourceHttpRequest): Promise<SourceHttpResponse<TBody>>;
}

/** 来源适配器使用的数据结构或契约。 */
export interface FetchSourceHttpClientOptions {
  readonly fetchImplementation?: typeof fetch;
  readonly rateLimitGate?: SourceRateLimitGate;
  /** 宿主在每一跳实际传输期间统一分配来源和网络额度。 */
  readonly runRequest?: <T>(
    sourceKey: string,
    signal: AbortSignal,
    send: () => Promise<T>,
    requestIntervalMs?: number,
  ) => Promise<T>;
  readonly userAgent?: string;
  readonly defaultTimeoutMs?: number;
  readonly defaultMaximumResponseBytes?: number;
  readonly maximumRedirects?: number;
}

/** 解析 Retry-After 响应头为绝对时间。 */
function retryAfter(headers: Headers): number | undefined {
  const value = headers.get('retry-after');
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Date.now() + seconds * 1_000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : date;
}

/** 将 HTTP 状态码映射为来源错误分类。 */
export function classifyStatus(status: number, headers: Headers = new Headers()): void {
  if (status === 401 || status === 403) {
    throw new SourceError(
      'access_blocked',
      `Official source rejected access with HTTP ${String(status)}.`,
    );
  }
  if (status === 404 || status === 410) {
    throw new SourceError('not_found', `Official source returned HTTP ${String(status)}.`);
  }
  if (status === 429) {
    const retryAfterAt = retryAfter(headers);
    throw new SourceError('rate_limited', 'Official source rate limited the request.', {
      ...(retryAfterAt === undefined ? {} : { retryAfterAt }),
    });
  }
  // 官网同一列表可能先返回空 405 再成功，交由任务层按网络错误重试。
  if (status >= 500 || status === 408 || status === 405) {
    throw new SourceError('temporary', `Official source returned HTTP ${String(status)}.`);
  }
  if (status >= 400) {
    throw new SourceError(
      'parse_changed',
      `Official source returned unexpected HTTP ${String(status)}.`,
    );
  }
}

/** 流式读取响应并强制执行字节上限。 */
async function readLimited(response: Response, maximumBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maximumBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new SourceError('parse_changed', 'Source response exceeded the configured size limit.');
  }
  const stream = response.body;
  if (stream === null) return new Uint8Array();
  const reader: ReadableStreamDefaultReader<Uint8Array> = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const result = await reader.read();
    if (result.done) break;
    total += result.value.byteLength;
    if (total > maximumBytes) {
      await reader.cancel().catch(() => undefined);
      throw new SourceError('parse_changed', 'Source response exceeded the configured size limit.');
    }
    chunks.push(result.value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/** 识别验证码或访问验证页面。 */
function containsAccessChallenge(text: string): boolean {
  const sample = text.slice(0, 20_000).toLowerCase();
  return /captcha|验证码|访问验证|安全验证|人机验证|确认您是人类|verify you are human/.test(sample);
}

/** 部分公开职位页包含共用的验证码脚本和隐藏登录框。仅对命中的完整 HTML 复核可见信号。 */
async function containsHtmlChallenge(text: string): Promise<boolean> {
  if (!containsAccessChallenge(text)) return false;
  if (
    !/<html\b/iu.test(text) ||
    !/<\/html>/iu.test(text) ||
    !/<script\b[^>]*\bsrc=["'][^"']*\/captcha\.js["']/iu.test(text) ||
    containsAccessChallenge(/<title\b[^>]*>([^<]*)</iu.exec(text)?.[1] ?? '')
  )
    return true;
  // 1、纯契约入口不加载 HTML 运行时。保留标题、验证组件及输入框提示，忽略静态脚本和未展开的登录框。
  const { convert } = await import('html-to-text');
  const visible = convert(text, {
    baseElements: { selectors: ['body'], returnDomByDefault: false },
    selectors: [
      { selector: 'div[id*="login"][style*="display: none"]', format: 'skip' },
      { selector: 'div[id*="login"][style*="display:none"]', format: 'skip' },
      { selector: 'input', format: 'challenge' },
      { selector: 'iframe', format: 'challenge' },
      { selector: 'div[class*="captcha"]', format: 'challenge' },
      { selector: 'div[id*="captcha"]', format: 'challenge' },
    ],
    formatters: {
      challenge: (element, _walk, builder) => {
        const attrs = element.attribs as Record<string, string> | undefined;
        builder.addInline(Object.values(attrs ?? {}).join(' '));
      },
    },
  });
  // 2、无正文的验证壳页仍拒绝处理，不能据此推断空列表。
  return !visible.trim() || containsAccessChallenge(visible);
}

/** 基于 Fetch 的官方来源 HTTP 客户端。 */
export class FetchSourceHttpClient implements SourceHttpClient {
  readonly #fetch: typeof fetch;
  readonly #gate: SourceRateLimitGate | null;
  readonly #runRequest: NonNullable<FetchSourceHttpClientOptions['runRequest']>;
  readonly #userAgent: string;
  readonly #defaultTimeoutMs: number;
  readonly #defaultMaximumResponseBytes: number;
  readonly #maximumRedirects: number;

  /** 执行来源组件对外暴露的操作。 */
  public constructor(options: FetchSourceHttpClientOptions = {}) {
    this.#fetch = options.fetchImplementation ?? fetch;
    this.#gate = options.rateLimitGate ?? null;
    this.#runRequest = options.runRequest ?? ((_key, _signal, send) => send());
    this.#userAgent = options.userAgent ?? 'JobHunter/0.1 (+local-personal-use)';
    this.#defaultTimeoutMs = options.defaultTimeoutMs ?? 15_000;
    this.#defaultMaximumResponseBytes = options.defaultMaximumResponseBytes ?? 2 * 1024 * 1024;
    this.#maximumRedirects = options.maximumRedirects ?? 3;
  }

  /** 执行受限请求、跟随官方重定向并解析正文。 */
  public async request<TBody = unknown>(
    // 1、执行限流和输入校验；2、校验官方 URL；3、处理有限重定向；4、限制响应并解析。
    request: SourceHttpRequest,
  ): Promise<SourceHttpResponse<TBody>> {
    if (request.signal.aborted) {
      throw new SourceError('temporary', 'Source request was aborted before dispatch.');
    }
    const timeoutMs = request.timeoutMs ?? this.#defaultTimeoutMs;
    const maximumBytes = request.maximumResponseBytes ?? this.#defaultMaximumResponseBytes;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
      throw new SourceError('invalid_config', 'Source request timeout is invalid.');
    }
    if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1) {
      throw new SourceError('invalid_config', 'Source response size limit is invalid.');
    }

    let current = validateOfficialUrl(request.url, request.allowedHosts);
    let signal = request.signal;
    try {
      for (let redirects = 0; redirects <= this.#maximumRedirects; redirects += 1) {
        await this.#gate?.beforeRequest({ sourceKey: request.sourceKey, signal });
        const { response, bytes } = await this.#runRequest(
          request.sourceKey,
          signal,
          async () => {
            // 首次排队不消耗传输预算。跳转重新申请名额，仍沿用第一次发送时开始的超时。
            if (redirects === 0)
              signal = AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]);
            const response = await withAbort(signal, () =>
              this.#fetch(current, {
                method: request.method ?? 'GET',
                ...(request.body === undefined ? {} : { body: request.body }),
                headers: {
                  accept:
                    request.responseType === 'json' ? 'application/json' : 'text/html,*/*;q=0.8',
                  'user-agent': this.#userAgent,
                  'x-jobhunter-request-id': request.requestId,
                  ...request.headers,
                },
                redirect: 'manual',
                signal,
              }),
            );
            if (response.status >= 300) {
              // 只让明确登记的业务错误进入适配器。大响应、非 JSON 和未知错误保留原分类。
              if (
                response.status >= 500 &&
                request.responseType === 'json' &&
                request.acceptServerError
              ) {
                const bytes = await withAbort(signal, () =>
                  readLimited(response, Math.min(maximumBytes, 4096)),
                ).catch(() => null);
                if (bytes) return { response, bytes };
              }
              // 释放重定向和错误响应的未读正文，清理失败不覆盖官网状态及重试时间。
              await response.body?.cancel().catch(() => undefined);
              classifyStatus(response.status, response.headers);
              return { response, bytes: null };
            }
            return {
              response,
              bytes: await withAbort(signal, () => readLimited(response, maximumBytes)),
            };
          },
          request.requestIntervalMs,
        );
        if (bytes === null) {
          const location = response.headers.get('location');
          if (!location || redirects === this.#maximumRedirects) {
            throw new SourceError('parse_changed', 'Source returned an invalid redirect chain.');
          }
          current = validateOfficialUrl(
            new URL(location, current).toString(),
            request.allowedHosts,
          );
          continue;
        }
        const text = new TextDecoder().decode(bytes);
        let body: unknown = text;
        if (request.responseType === 'json') {
          try {
            body = JSON.parse(text) as unknown;
          } catch (error) {
            if (response.status >= 500) classifyStatus(response.status, response.headers);
            if (containsAccessChallenge(text)) {
              throw new SourceError(
                'access_blocked',
                'Source returned an access verification page.',
              );
            }
            throw new SourceError('parse_changed', 'Source returned malformed JSON.', {
              cause: error,
            });
          }
          if (response.status >= 500 && !request.acceptServerError?.(response.status, body))
            classifyStatus(response.status, response.headers);
          // 结构化响应仅检查顶层消息，职位正文可能包含“安全验证”等业务用语。
          const message =
            typeof body === 'object' && body !== null && 'message' in body ? body.message : body;
          if (typeof message === 'string' && containsAccessChallenge(message)) {
            throw new SourceError('access_blocked', 'Source returned an access verification page.');
          }
        } else if (await containsHtmlChallenge(text)) {
          throw new SourceError('access_blocked', 'Source returned an access verification page.');
        }
        return {
          status: response.status,
          url: response.url || current.toString(),
          headers: response.headers,
          body: body as TBody,
        };
      }
      throw new SourceError('parse_changed', 'Source redirect limit was exceeded.');
    } catch (error) {
      if (error instanceof SourceError) throw error;
      if (signal.aborted) {
        throw new SourceError('temporary', 'Source request was aborted or timed out.', {
          cause: error,
        });
      }
      throw new SourceError('temporary', 'Source request failed.', { cause: error });
    }
  }
}
