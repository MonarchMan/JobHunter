import {
  associateBrowserFailure,
  clearPlatformResponse,
  discardPlatformResponse,
  platformResponseText,
} from '../../application/response-diagnostics.js';
import { recordPlatformRequest } from '../../application/platform-requests.js';
import { measurePlatformParse } from '../../application/platform-metrics.js';
import { createHash } from 'node:crypto';
import { PlatformRequestPacer, type PlatformNetwork } from '../browser/request-pacing.js';
import { z } from 'zod';
import {
  PlatformError,
  platformHttpError,
  platformSessionPageLimit,
  type PlatformSession,
  type PlatformBatch,
  type PlatformRowObserver,
  type PlatformJobDetail,
} from '@jobhunter/recruitment/platform-contracts';

/** 异步等待中取消状态会改变，统一从当前信号重新读取。 */
function isAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}

const endpoint = 'https://we.51job.com/api/job/search-pc';
const queryKeys = new Set(
  'api_key timestamp keyword searchType function industry jobArea jobArea2 landmark metro salary workYear degree companyType companySize jobType issueDate sortType pageNum requestId keywordType pageSize source accountId pageCode scene decode__1048'.split(
    ' ',
  ),
);
const dynamicKeys = new Set(['timestamp', 'pageNum', 'requestId', 'decode__1048']);
const headerKeys = new Set(
  'sec-ch-ua-platform sign referer partner property sec-ch-ua sec-ch-ua-mobile uuid user-token account-id user-agent accept from-domain accept-language cookie priority sec-fetch-dest sec-fetch-mode sec-fetch-site'.split(
    ' ',
  ),
);
const identifier = z
  .union([z.string().regex(/^\d+$/), z.number().int().positive()])
  .transform(String);
const text = z.string().max(2000);
const row = z.object({
  jobId: identifier,
  coId: z.union([identifier, z.literal(''), z.null()]).optional(),
  jobName: text.min(1),
  companyName: text.min(1),
  jobAreaString: text,
  provideSalaryString: text,
  workYearString: text,
  degreeString: text,
  jobHref: z.string().max(4096),
  companyHref: z.unknown().optional(),
  jobScheme: z.unknown().optional(),
  jobDescribe: z
    .string()
    .trim()
    .min(1)
    .max(200_000)
    .refine((value) => !/<\/?[a-z][^>]*>/i.test(value)),
});
const body = z.object({
  job: z.object({ items: z.array(row).max(20), totalCount: z.number().int().nonnegative() }),
});

/** 固定失败阶段，不允许将原始响应、字段值或请求地址带入诊断。 */
type Job51ParseStage =
  | 'request_template'
  | 'query_changed'
  | 'content_type'
  | 'missing_body'
  | 'body_limit'
  | 'json'
  | 'envelope'
  | 'job_schema'
  | 'pagination'
  | 'detail_url'
  | 'detail_identity';

/** 保持统一失败类别，同时让任务记录可区分具体校验阶段。 */
class Job51ParseError extends PlatformError {
  public constructor(public readonly stage: Job51ParseStage) {
    super(
      'parse_changed',
      null,
      stage,
      stage === 'request_template' || stage === 'query_changed' ? undefined : { httpStatus: 200 },
    );
    this.message = `${this.message} [51job:${stage}]`;
  }
}

/** 普通职位核对详情路径，校招专题另核对同条 App 链接。无法核验时不暴露原始链接。 */
function job51SourceUrl(item: z.infer<typeof row>): string | undefined {
  const url = URL.parse(item.jobHref);
  if (!url || url.username || url.password) return undefined;
  if (url.origin === 'https://jobs.51job.com' && url.pathname.endsWith(`/${item.jobId}.html`)) {
    url.search = '';
    url.hash = '';
    return url.href;
  }
  if (
    url.origin === 'https://campus.51job.com' &&
    /^\/[\w-]+\/job\.html$/.test(url.pathname) &&
    !url.search &&
    !url.hash &&
    item.companyHref === item.jobHref &&
    typeof item.jobScheme === 'string'
  ) {
    const scheme = URL.parse(item.jobScheme);
    if (
      scheme?.protocol === 'qiancheng:' &&
      scheme.host === 'home' &&
      !scheme.username &&
      !scheme.password &&
      scheme.pathname === '/show_job_info' &&
      scheme.searchParams.getAll('jobid').length === 1 &&
      scheme.searchParams.get('jobid') === item.jobId
    )
      return url.href;
  }
  return undefined;
}

/** 列表端点可能以 HTTP 200 返回官网验证页，只有明确的 WAF 标记才报告访问受限。 */
export function job51ContentTypeError(body: string): PlatformError {
  return /<meta\s+name=["']aliyun_waf_aa["']/i.test(body)
    ? platformHttpError('access_blocked', 200, 'verification_required')
    : new Job51ParseError('content_type');
}

/** 官网当前页已观察的原始请求；只留内存，禁止写任务或日志。 */
export interface Job51RequestTemplate {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
}

/** 固定端点与字段校验，原始签名与参数顺序不被重建。 */
function checkedTemplate(input: Job51RequestTemplate): {
  template: Job51RequestTemplate;
  page: number;
  fingerprint: string;
} {
  // 1、拒绝任意地址、重复字段及未知字段，避免凭据被带向其他资源。
  const url = new URL(input.url);
  if (
    `${url.origin}${url.pathname}` !== endpoint ||
    url.username ||
    url.password ||
    url.hash ||
    input.url.length > 32768
  )
    throw new Error('Invalid URL');
  for (const key of url.searchParams.keys())
    if (!queryKeys.has(key) || url.searchParams.getAll(key).length !== 1)
      throw new Error('Unknown query');
  const page = Number(url.searchParams.get('pageNum'));
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    url.searchParams.get('pageSize') !== '20' ||
    url.searchParams.get('api_key') !== '51job'
  )
    throw new Error('Invalid page');
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.headers)) {
    const name = key.toLowerCase();
    if (
      name.startsWith(':') ||
      ['host', 'connection', 'content-length', 'accept-encoding'].includes(name)
    )
      continue;
    if (
      !headerKeys.has(name) ||
      typeof value !== 'string' ||
      value.length > 32768 ||
      /[\r\n]/.test(value)
    )
      throw new Error('Invalid header');
    headers[name] = value;
  }
  // 2、查询身份不包含页码与访问参数；账号切换同样不能混入当前工作集。
  const fingerprint = JSON.stringify(
    [...url.searchParams]
      .filter(([k]) => !dynamicKeys.has(k))
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  return {
    template: { url: input.url, headers },
    page,
    fingerprint: createHash('sha256').update(fingerprint).digest('hex'),
  };
}

/** 每个已验证页只允许一种载荷。浏览器模式的队列不保留请求头、签名或原始地址。 */
type Job51Page =
  | { readonly page: number; readonly template: Job51RequestTemplate }
  | { readonly page: number; readonly body: string };

/** 两种模式共享官网列表协议、分页与详情校验。仅显式 HTTP 诊断重发请求。 */
export class Job51HttpSession implements PlatformSession {
  readonly #pages = new Map<number, Job51Page>();
  readonly #loading = new Set<number>();
  #notify: (() => void) | undefined;
  public readonly browserMode: boolean;
  #fingerprint: string | undefined;
  #page = 0;
  #count = 0;
  #ended = false;
  #busy = false;
  #failure: PlatformError | undefined;
  readonly #abort = new AbortController();
  readonly #details = new Map<string, PlatformJobDetail>();
  readonly #seen = new Set<string>();
  readonly #fetch: typeof fetch;
  readonly #pacer: PlatformRequestPacer;
  readonly #loadNextPage: ((currentPage: number, signal: AbortSignal) => Promise<void>) | undefined;
  readonly #expectedKeyword: string | undefined;

  public constructor(
    input: {
      readonly fetch?: typeof fetch;
      readonly browserMode?: boolean;
      readonly requestIntervalMs?: number;
      readonly network?: PlatformNetwork | undefined;
      /** 资料搜索连接须核对官网签名模板确实属于所选词。 */
      readonly expectedKeyword?: string;
      /** 只有 Worker 自建页可通过官网正常分页触发下一批加载。 */
      readonly loadNextPage?: (currentPage: number, signal: AbortSignal) => Promise<void>;
    } = {},
  ) {
    this.#fetch = input.fetch ?? fetch;
    this.browserMode = input.browserMode ?? false;
    this.#pacer = new PlatformRequestPacer(input.requestIntervalMs, Date.now, input.network);
    this.#loadNextPage = input.loadNextPage;
    this.#expectedKeyword = input.expectedKeyword;
  }

  /** 观察器在冻结后不再收集认证数据，连接本身仍可保留至显式断开。 */
  public get active(): boolean {
    return !this.#abort.signal.aborted;
  }

  /** 仅 HTTP 模式可接收模板，浏览器模式不得回退为独立 HTTP 请求。 */
  public offer(input: Job51RequestTemplate): void {
    if (this.browserMode) return;
    const next = this.#check(input);
    if (next) this.#enqueue(next);
  }

  /** 浏览器模式在请求开始时只提取页码和查询摘要，预取期间禁止重复点击。 */
  public beginBrowserPage(url: string): number | undefined {
    if (!this.browserMode) return;
    const next = this.#check({ url, headers: {} });
    if (!next || this.#loading.has(next.page) || this.#pages.has(next.page)) return;
    // 在途请求与已到达的预取页共享上限，避免单关键词缓存整轮原始正文。
    if (this.#loading.size + this.#pages.size >= 5) {
      this.fail(new PlatformError('parse_changed', null, 'pagination'));
      return;
    }
    this.#loading.add(next.page);
    return next.page;
  }

  /** 只消费对应请求完整结束后交付的一份有界 JSON。 */
  public offerBrowserBody(page: number, body: string): void {
    if (!this.#loading.delete(page) || !this.active || this.#ended || page <= this.#page) return;
    if (Buffer.byteLength(body) > 2 * 1024 * 1024) {
      this.fail(new Job51ParseError('body_limit'));
      return;
    }
    this.#enqueue({ page, body });
  }

  /** 同一搜索由首个有效模板固定，后续每页均核对用户意向和分页参数。 */
  #check(input: Job51RequestTemplate): ReturnType<typeof checkedTemplate> | undefined {
    if (this.#abort.signal.aborted || this.#ended) return;
    try {
      const next = checkedTemplate(input);
      if (
        this.#expectedKeyword !== undefined &&
        new URL(next.template.url).searchParams.get('keyword') !== this.#expectedKeyword
      )
        throw new Job51ParseError('query_changed');
      if (this.#fingerprint !== undefined && this.#fingerprint !== next.fingerprint)
        throw new Job51ParseError('query_changed');
      if (next.page <= this.#page) return;
      if (
        (this.#loadNextPage || this.#expectedKeyword !== undefined) &&
        next.page > platformSessionPageLimit
      )
        return;
      this.#fingerprint = next.fingerprint;
      return next;
    } catch (error) {
      this.fail(error instanceof Job51ParseError ? error : new Job51ParseError('request_template'));
      return undefined;
    }
  }

  /** 借用页允许用户自行选页，自建页预取有界排队，不覆盖尚未消费的前页。 */
  #enqueue(next: Job51Page): void {
    if (!this.#loadNextPage && this.#expectedKeyword === undefined) this.#pages.clear();
    this.#pages.set(next.page, next);
    this.#notify?.();
  }

  /** 页面失效或观察到访问失败时冻结，不替用户刷新或重连。 */
  public fail(error: PlatformError): void {
    this.#failure = error;
    this.disconnect();
  }

  /** 用户显式读取；自建页可正常翻页一次，最多等待 90 秒官网列表。 */
  public async readNext(
    caller: AbortSignal,
    observe?: PlatformRowObserver,
  ): Promise<PlatformBatch> {
    if (this.#failure) throw this.#failure;
    if (this.#busy || this.#abort.signal.aborted || caller.aborted)
      throw new PlatformError('session_unavailable');
    this.#busy = true;
    const signal = AbortSignal.any([caller, this.#abort.signal]);
    let waitingForPage = false;
    let browserBody: string | undefined;
    try {
      // 1、末页无需再请求；本地上限不能被当作完整来源覆盖。
      if (this.#ended) return { candidates: [], hasMore: false };
      if (this.#count >= platformSessionPageLimit) throw new PlatformError('session_unavailable');
      const ready = this.#readyPage();
      waitingForPage = !ready;
      const selected = ready ?? (await this.#nextPage(signal));
      this.#pages.delete(selected.page);
      // 失败会直接冻结会话，在途请求的重复事件也不能再次入队。
      this.#page = selected.page;
      waitingForPage = false;
      // 2、默认消费浏览器已接收的正文。显式 HTTP 模式才使用已核验模板发送请求。
      if ('body' in selected) browserBody = selected.body;
      const responseText =
        'body' in selected
          ? selected.body
          : await this.#pacer.run(signal, () => this.#readList(selected.template, signal));
      let raw: unknown;
      try {
        raw = measurePlatformParse((): unknown => JSON.parse(responseText));
      } catch {
        throw new Job51ParseError('json');
      }
      const envelope = z
        .object({ status: z.string(), resultbody: z.unknown().optional() })
        .safeParse(raw);
      if (!envelope.success) throw new Job51ParseError('envelope');
      if (envelope.data.status !== '1') throw platformHttpError('upstream_error', 200);
      const parsed = measurePlatformParse(() => body.safeParse(envelope.data.resultbody));
      if (!parsed.success) throw new Job51ParseError('job_schema');
      const { items, totalCount } = parsed.data.job;
      if (
        new Set(items.map((i) => i.jobId)).size !== items.length ||
        (items.length > 0 && items.every((i) => this.#seen.has(i.jobId))) ||
        (items.length === 0 && totalCount > 0) ||
        (selected.page - 1) * 20 + items.length > totalCount ||
        (selected.page * 20 < totalCount && items.length !== 20)
      )
        throw new Job51ParseError('pagination');
      // 3、稳定身份与正文校验后仅投影职位字段，不留招聘者与定位等无关资料。
      const candidates: PlatformBatch['candidates'][number][] = [];
      let skippedMissingCompanyId = 0;
      for (const [index, item] of items.entries()) {
        this.#seen.add(item.jobId);
        const sourceUrl = job51SourceUrl(item);
        const job = {
          externalJobId: item.jobId,
          title: item.jobName,
          company: item.companyName,
        };
        // 3.a、缺少公司身份时只报告核验通过的链接；不因诊断所需的链接无效而终止整批。
        if (!item.coId) {
          skippedMissingCompanyId++;
          observe?.({ ...job, sourceUrl }, index + 1, 'missing_company');
          continue;
        }
        if (!sourceUrl) throw new Job51ParseError('detail_url');
        const candidate = {
          ...job,
          sourceUrl,
          externalCompanyId: item.coId,
          city: item.jobAreaString,
          salary: item.provideSalaryString,
          experience: item.workYearString,
          education: item.degreeString,
        };
        const old = this.#details.get(item.jobId);
        if (
          old &&
          (old.externalCompanyId !== candidate.externalCompanyId ||
            old.title !== candidate.title ||
            old.company !== candidate.company)
        )
          throw new Job51ParseError('detail_identity');
        this.#details.set(item.jobId, { ...candidate, description: item.jobDescribe });
        // 3.b、先核对身份再报告跨页重复，保留候选原序号供后续筛选和详情诊断。
        if (old) observe?.({ ...job, sourceUrl }, index + 1, 'duplicate');
        else {
          candidates.push(candidate);
          observe?.(candidate, index + 1);
        }
      }
      signal.throwIfAborted();
      this.#count++;
      this.#ended = selected.page * 20 >= totalCount;
      if (this.#ended) this.#pages.clear();
      return {
        candidates,
        hasMore: !this.#ended,
        skippedMissingCompanyId,
        ...(items.length !== candidates.length + skippedMissingCompanyId
          ? { receivedCount: items.length }
          : {}),
        ...(!this.#ended && this.#count >= platformSessionPageLimit
          ? { capacityReached: true }
          : {}),
      };
    } catch (error) {
      const failure =
        this.#currentFailure() ??
        (error instanceof PlatformError
          ? error
          : new PlatformError(
              waitingForPage || signal.aborted ? 'session_unavailable' : 'network_error',
              null,
              waitingForPage && !isAborted(caller) && !isAborted(this.#abort.signal)
                ? this.browserMode
                  ? 'browser_response_timeout'
                  : 'template_required'
                : null,
            ));
      if (browserBody !== undefined) associateBrowserFailure(failure, 200, browserBody);
      this.fail(failure);
      throw failure;
    } finally {
      this.#busy = false;
    }
  }

  /** 所有消费路径共用同一页码判据，首屏、预取和主动点击均不得越页。 */
  #readyPage(): Job51Page | undefined {
    if (!this.#loadNextPage && this.#expectedKeyword === undefined)
      return this.#pages.values().next().value;
    return this.#pages.get(this.#page + 1);
  }

  /** 首屏和借用页只观察。自建页主动翻页时，收到本页载荷或超时才归还网络名额。 */
  async #nextPage(signal: AbortSignal): Promise<Job51Page> {
    const wait = (active: AbortSignal): Promise<Job51Page> => {
      const pending = Promise.withResolvers<Job51Page>();
      const cancel = (): void => {
        pending.reject(new Error('Page wait cancelled'));
      };
      this.#notify = () => {
        const ready = this.#readyPage();
        if (ready) pending.resolve(ready);
      };
      active.addEventListener('abort', cancel, { once: true });
      if (active.aborted) cancel();
      else this.#notify();
      return pending.promise.finally(() => {
        active.removeEventListener('abort', cancel);
        this.#notify = undefined;
      });
    };
    const load = this.#loadNextPage;
    if (!load || !this.#page || this.#pages.size || this.#loading.size)
      return wait(AbortSignal.any([signal, AbortSignal.timeout(90_000)]));
    return this.#pacer.run(signal, async () => {
      // 排队期间可能已预取下一页，不能重复点击。
      const ready = this.#readyPage();
      if (ready) return ready;
      const active = AbortSignal.any([signal, AbortSignal.timeout(90_000)]);
      if (this.#pages.size || this.#loading.size) return wait(active);
      // 控件不可用时没有触发请求；确认点击后即计入，随后的响应失败不会撤销计数。
      await load(this.#page, active);
      recordPlatformRequest(this.browserMode ? 'list' : 'navigation');
      return wait(active);
    });
  }

  /** 请求预算覆盖正文读取及异常响应回收，等待请求间隔时不占名额。 */
  async #readList(template: Job51RequestTemplate, signal: AbortSignal): Promise<string> {
    const active = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
    clearPlatformResponse();
    recordPlatformRequest('list');
    const response = await this.#fetch(template.url, {
      headers: template.headers,
      signal: active,
      redirect: 'manual',
    });
    if (response.status !== 200) {
      await discardPlatformResponse(response, active);
      throw platformHttpError(
        response.status === 429
          ? 'rate_limited'
          : response.status === 403
            ? 'access_blocked'
            : 'upstream_error',
        response.status,
      );
    }
    const isJson = response.headers.get('content-type')?.includes('json');
    const reader = response.body?.getReader();
    if (!reader && !isJson) throw new Job51ParseError('content_type');
    if (!reader) throw new Job51ParseError('missing_body');
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        active.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 2 * 1024 * 1024) throw new Job51ParseError('body_limit');
        chunks.push(value);
      }
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
    const responseText = platformResponseText(response, chunks);
    if (!isJson) throw job51ContentTypeError(responseText);
    return responseText;
  }

  /** 本轮列表已包含正文，不能让旧缓存覆盖新内容。 */
  public detailEvidence(): { inline: true } {
    return { inline: true };
  }

  /** 只消费本次实时列表已校验的完整正文，不伪称重新读取详情接口。 */
  public readDetail(id: string, signal: AbortSignal): Promise<PlatformJobDetail> {
    return Promise.resolve().then(() => {
      if (signal.aborted || this.#abort.signal.aborted || this.#busy)
        throw this.#failure ?? new PlatformError('session_unavailable');
      const detail = this.#details.get(id);
      if (!detail) throw new PlatformError('session_unavailable');
      return { ...detail };
    });
  }

  /** 异步请求期间观察器也可能冻结会话，因此在 catch 时重新读取错误。 */
  #currentFailure(): PlatformError | undefined {
    return this.#failure;
  }

  /** 清理凭据与候选，浏览器连接仍由外层拥有。 */
  public disconnect(): void {
    this.#abort.abort();
    this.#pages.clear();
    this.#loading.clear();
    this.#fingerprint = undefined;
    this.#details.clear();
    this.#seen.clear();
  }
}
