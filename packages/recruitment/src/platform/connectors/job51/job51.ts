import {
  clearPlatformResponse,
  discardPlatformResponse,
  platformResponseText,
} from '../../application/response-diagnostics.js';
import { recordPlatformRequest } from '../../application/platform-requests.js';
import { measurePlatformParse } from '../../application/platform-metrics.js';
import { setTimeout as delay } from 'node:timers/promises';
import { PlatformRequestPacer, type PlatformNetwork } from '../browser/request-pacing.js';
import { z } from 'zod';
import {
  PlatformError,
  platformHttpError,
  platformSessionPageLimit,
  type PlatformSession,
  type PlatformBatch,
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
    super('parse_changed', null, stage);
    this.message = `${this.message} [51job:${stage}]`;
  }
}

/** 普通职位核对详情路径；共用校招专题入口时，从同条 App 链接独立核对职位身份。 */
function job51SourceUrl(item: z.infer<typeof row>): string {
  const url = URL.parse(item.jobHref);
  if (!url || url.username || url.password) throw new Job51ParseError('detail_url');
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
  throw new Job51ParseError('detail_url');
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
  return { template: { url: input.url, headers }, page, fingerprint };
}

/** 前程无忧仅消费用户官网操作产生的批次，JSON 完整正文复用于详情。 */
export class Job51HttpSession implements PlatformSession {
  readonly #templates = new Map<number, ReturnType<typeof checkedTemplate>>();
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
      readonly requestIntervalMs?: number;
      readonly network?: PlatformNetwork | undefined;
      /** 资料搜索连接须核对官网签名模板确实属于所选词。 */
      readonly expectedKeyword?: string;
      /** 仅 Worker 自建页可通过官网正常分页产生下一批签名模板。 */
      readonly loadNextPage?: (currentPage: number, signal: AbortSignal) => Promise<void>;
    } = {},
  ) {
    this.#fetch = input.fetch ?? fetch;
    this.#pacer = new PlatformRequestPacer(input.requestIntervalMs, Date.now, input.network);
    this.#loadNextPage = input.loadNextPage;
    this.#expectedKeyword = input.expectedKeyword;
  }

  /** 观察器在冻结后不再收集认证数据，连接本身仍可保留至显式断开。 */
  public get active(): boolean {
    return !this.#abort.signal.aborted;
  }

  /** 自建页按页码缓存成功模板，乱序预取不覆盖尚未读取的前页。 */
  public offer(input: Job51RequestTemplate): void {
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
      // 借用页由用户选页，可以直接从首页跳到末页。自建页仅保留本轮可消费的页码。
      if (!this.#loadNextPage && this.#expectedKeyword === undefined) this.#templates.clear();
      else if (next.page > platformSessionPageLimit) return;
      this.#fingerprint = next.fingerprint;
      this.#templates.set(next.page, next);
    } catch (error) {
      this.fail(error instanceof Job51ParseError ? error : new Job51ParseError('request_template'));
    }
  }

  /** 页面失效或观察到访问失败时冻结，不替用户刷新或重连。 */
  public fail(error: PlatformError): void {
    this.#failure = error;
    this.disconnect();
  }

  /** 用户显式读取；自建页可正常翻页一次，最多等待 90 秒官网新模板。 */
  public async readNext(caller: AbortSignal): Promise<PlatformBatch> {
    if (this.#failure) throw this.#failure;
    if (this.#busy || this.#abort.signal.aborted || caller.aborted)
      throw new PlatformError('session_unavailable');
    this.#busy = true;
    const signal = AbortSignal.any([caller, this.#abort.signal]);
    let waitingForTemplate = false;
    try {
      // 1、末页无需再请求；本地上限不能被当作完整来源覆盖。
      if (this.#ended) return { candidates: [], hasMore: false };
      if (this.#count >= platformSessionPageLimit) throw new PlatformError('session_unavailable');
      const ready = this.#readyTemplate();
      waitingForTemplate = !ready;
      const selected = ready ?? (await this.#nextTemplate(signal));
      this.#templates.delete(selected.page);
      // 失败会直接冻结会话，在途请求的重复事件也不能再次入队。
      this.#page = selected.page;
      waitingForTemplate = false;
      // 2、原样发送已观察 URL，禁止跳转、自动重试或修改签名。
      const responseText = await this.#pacer.run(signal, () =>
        this.#readList(selected.template, signal),
      );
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
      if (envelope.data.status !== '1') throw new PlatformError('upstream_error');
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
      for (const item of items) {
        this.#seen.add(item.jobId);
        if (!item.coId) {
          skippedMissingCompanyId++;
          continue;
        }
        const detail: PlatformJobDetail = {
          externalJobId: item.jobId,
          externalCompanyId: item.coId,
          title: item.jobName,
          company: item.companyName,
          city: item.jobAreaString,
          salary: item.provideSalaryString,
          experience: item.workYearString,
          education: item.degreeString,
          sourceUrl: job51SourceUrl(item),
          description: item.jobDescribe,
        };
        const old = this.#details.get(item.jobId);
        if (
          old &&
          (old.externalCompanyId !== detail.externalCompanyId ||
            old.title !== detail.title ||
            old.company !== detail.company)
        )
          throw new Job51ParseError('detail_identity');
        this.#details.set(item.jobId, detail);
        if (!old) {
          candidates.push({
            externalJobId: detail.externalJobId,
            externalCompanyId: detail.externalCompanyId,
            title: detail.title,
            company: detail.company,
            city: detail.city,
            salary: detail.salary,
            experience: detail.experience,
            education: detail.education,
            sourceUrl: detail.sourceUrl,
          });
        }
      }
      signal.throwIfAborted();
      this.#count++;
      this.#ended = selected.page * 20 >= totalCount;
      if (this.#ended) this.#templates.clear();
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
              waitingForTemplate || signal.aborted ? 'session_unavailable' : 'network_error',
              null,
              waitingForTemplate && !isAborted(caller) && !isAborted(this.#abort.signal)
                ? 'template_required'
                : null,
            ));
      this.fail(failure);
      throw failure;
    } finally {
      this.#busy = false;
    }
  }

  /** 所有消费路径共用同一页码判据，首屏、预取和主动点击均不得越页。 */
  #readyTemplate(): ReturnType<typeof checkedTemplate> | undefined {
    if (!this.#loadNextPage && this.#expectedKeyword === undefined)
      return this.#templates.values().next().value;
    return this.#templates.get(this.#page + 1);
  }

  /** 首屏和借用页只观察。自建页主动翻页时，等到新模板到达再归还网络名额。 */
  async #nextTemplate(signal: AbortSignal): Promise<ReturnType<typeof checkedTemplate>> {
    const wait = async (active: AbortSignal): Promise<ReturnType<typeof checkedTemplate>> => {
      for (;;) {
        const ready = this.#readyTemplate();
        if (ready) return ready;
        await delay(100, undefined, { signal: active });
      }
    };
    const load = this.#loadNextPage;
    if (!load || !this.#page || this.#templates.size)
      return wait(AbortSignal.any([signal, AbortSignal.timeout(90_000)]));
    return this.#pacer.run(signal, async () => {
      // 排队期间可能已预取下一页，不能重复点击。
      const ready = this.#readyTemplate();
      if (ready) return ready;
      const active = AbortSignal.any([signal, AbortSignal.timeout(90_000)]);
      if (this.#templates.size) return wait(active);
      // 控件不可用时没有触发请求；确认点击后即计入，随后的响应失败不会撤销计数。
      await load(this.#page, active);
      recordPlatformRequest('navigation');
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
    this.#templates.clear();
    this.#fingerprint = undefined;
    this.#details.clear();
    this.#seen.clear();
  }
}
