import type { CompanyId, JobSourceId } from '@jobhunter/common/domain';
import type {
  CanonicalJobFamily,
  CanonicalJobSubfamily,
  NormalizedJob,
} from '@jobhunter/recruitment/domain';
import { z } from 'zod';
import type { SourceErrorCategory } from './errors.js';
import type { SourceHttpClient } from './http-client.js';

/** 捕获列表响应、复用匿名页面重放 JSON 请求的协议键。 */
export type SourceJsonResponseShape =
  | 'ats-job-posts'
  | 'alibaba-campus'
  | 'antgroup-jobs'
  | 'huawei-campus'
  | 'meituan-jobs'
  | 'qihoo360-jobs'
  | 'xiaomi-jobs'
  | 'bilibili-social'
  | 'bilibili-campus'
  | 'bilibili-intern'
  | 'netease-jobs';

/** 仅允许首方静态协议，页面对象不跨越来源契约。 */
export type SourcePageCollectionResponseShape =
  | SourceJsonResponseShape
  | 'kuaishou-jobs'
  | 'didi-moka'
  | 'didi-moka-detail'
  | 'dji-moka'
  | 'moka-public-jobs'
  | 'icbc-jobs'
  | 'espressif-jobs'
  | 'jcet-sap'
  | 'moka-public-page'
  | 'cmcc-jobs'
  | 'cxtc-campus'
  | '51job-campus-project'
  | 'wanxiang-jobs';

/** 宿主按物理来源调度单次主动请求，操作完成后归还网络名额，不接管浏览器会话。 */
export type SourcePageRequestRunner = <T>(
  signal: AbortSignal,
  send: () => Promise<T>,
) => Promise<T>;

/** 来源适配器使用的数据结构或契约。 */
export interface SourcePageCollectionRequest {
  readonly sourceKey: string;
  /** 由物理来源快照绑定。站点翻页自身的最短间隔仍单独保留。 */
  readonly requestIntervalMs?: number | undefined;
  /** 同轮列表与必需详情共享的资源释放边界；不暴露浏览器对象及释放权限。 */
  readonly syncScope?: Pick<AsyncDisposableStack, 'defer' | 'disposed'>;
  /** 复合入口的注册键用于限流，驱动仍用原始协议键核对站点。 */
  readonly rateLimitKey?: string;
  /** 由宿主从当前物理来源的内置目录注入，只额外授权该官网落地页及其同源列表。 */
  readonly catalogOrigin?: string;
  /** 首次导航、后续翻页和详情分别申请，等待间隔及消费页面时不占用名额。 */
  readonly runRequest?: SourcePageRequestRunner;
  /** 流式驱动等待本页处理完成再翻页，已交付页不再放进返回集合。 */
  readonly onPage?: (page: SourcePageCollectionPage) => Promise<void>;
  readonly probe?: boolean;
  readonly requestId: string;
  readonly url: string;
  readonly allowedHosts: readonly string[];
  readonly signal: AbortSignal;
  readonly timeoutMs: number;
  /** Whole-collection timeout; independent from a single navigation or JSON request timeout. */
  readonly operationTimeoutMs?: number;
  readonly maximumPages: number;
  readonly maximumResponseBytes: number;
  /** Adapter-configured JSON page capacity used after the browser initializes the session. */
  readonly pageSize?: number;
  /** 显式采样只影响采集范围，必须由驱动报告 partial。 */
  readonly pageSampling?: 'sequential' | 'first-last';
  /** 同一采集会话的 JSON 请求最小间隔；浏览器初始化请求之后同样适用。 */
  readonly minimumRequestIntervalMs?: number;
  /** Official list endpoint path observed from the rendered page session. */
  readonly listEndpointPath: string;
  readonly responseShape: SourcePageCollectionResponseShape;
  /** Moka 展开卡片按站点需要附带标题栏，或在独立详情核实正文媒体。 */
  readonly mokaExpandedCards?: 'headers' | 'verify-body';
  /** 飞书隐藏招聘性质的门户，当前分区与互补分区须共同覆盖未筛选列表。 */
  readonly feishuRecruitment?: { readonly selected: string; readonly other: string };
  /** 需要重放首页的 JSON 门户仅接收本站核实的职类编码。 */
  readonly categoryIds?: readonly string[];
}

/** 来源适配器使用的数据结构或契约。 */
export interface SourcePageCollectionPage {
  readonly page: number;
  readonly url: string;
  readonly records: readonly Record<string, unknown>[];
  readonly total: number | null;
  /** 网页有明确的下一页控件时，使用其状态判断实际结束边界。 */
  readonly hasNext?: boolean;
  readonly capturedAt: number;
}

/** 来源适配器使用的数据结构或契约。 */
export interface SourcePageCollection {
  readonly pages: readonly SourcePageCollectionPage[];
  readonly coverage: 'complete' | 'partial' | 'unknown';
  readonly diagnostics?: DiscoveryDiagnostics;
}

/** 来源适配器使用的数据结构或契约。 */
export interface SourcePageClient {
  snapshot(request: {
    readonly sourceKey: string;
    readonly requestIntervalMs?: number | undefined;
    readonly runRequest?: SourcePageRequestRunner;
    readonly requestId: string;
    readonly url: string;
    readonly allowedHosts: readonly string[];
    readonly signal: AbortSignal;
    readonly timeoutMs: number;
    readonly maximumResponseBytes: number;
  }): Promise<{ readonly url: string; readonly html: string; readonly capturedAt: number }>;
  /** 同一会话内采集。批量驱动返回全部页面，流式驱动逐页等待确认并返回空页数组及最终证据。 */
  readonly collect?: (request: SourcePageCollectionRequest) => Promise<SourcePageCollection>;
}

/** 来源适配器元数据 Schema。 */
export const sourceMetadataSchema = z
  .object({
    key: z
      .string()
      .min(1)
      .regex(/^[a-z0-9][a-z0-9._-]*$/),
    version: z.string().min(1),
    company: z.object({ slug: z.string().min(1), name: z.string().min(1) }).strict(),
    recruitmentType: z.enum(['social', 'campus', 'mixed']),
    canonicalEntryUrl: z.url({ protocol: /^https?$/ }),
    officialHosts: z.array(z.string().min(1)).min(1),
    capabilities: z
      .object({
        // required 必须取得正文才可入库；deferred 是已有列表正文后的异步补充。
        detail: z.enum(['inline', 'deferred', 'required']),
        pagination: z.enum(['none', 'page', 'cursor']),
        transport: z.enum(['json', 'embedded_json', 'html', 'browser']),
      })
      .strict(),
    defaultRateLimit: z
      .object({ requestsPerMinute: z.number().positive(), burst: z.number().int().positive() })
      .strict(),
    externalIdFingerprintVersion: z.string().min(1).nullable(),
  })
  .strict();

/** 来源适配器使用的类型约束。 */
export type SourceMetadata = z.infer<typeof sourceMetadataSchema>;

/** 来源发现职位的最小结构。 */
export const discoveredJobSchema = z
  .object({
    externalJobId: z.string().min(1),
    sourceUrl: z.url({ protocol: /^https?$/ }),
    raw: z.unknown(),
    // 仅在身份与招聘类别已确认、官网未提供正文时标记；同步仍将该 ID 视为已见。
    skip: z
      .object({
        reason: z.literal('missing_official_body'),
        recruitmentCategory: z.enum(['internship', 'campus', 'social']),
      })
      .strict()
      .optional(),
  })
  .strict();

/** 来源适配器使用的类型约束。 */
export type DiscoveredJob = z.infer<typeof discoveredJobSchema>;

/** 来源适配器使用的类型约束。 */
export type DiscoveryCoverage = 'complete' | 'partial' | 'unknown';

/** 来源适配器使用的数据结构或契约。 */
export interface DiscoveryDiagnostics {
  /** 一个物理来源覆盖多个官网专题时，统计每个专题独立发现数，允许不同专题包含同一职位。 */
  readonly portalCounts?: readonly {
    readonly key: string;
    readonly pages: number;
    readonly discoveredCount: number;
    readonly coverage: DiscoveryCoverage;
  }[];
  /** 仅显式为 true 时才有充分证据处理未见职位，不影响已发现记录的同步成功。 */
  readonly absenceReliable?: boolean;
  readonly reason: string | null;
  readonly retryable: boolean;
  readonly expectedCount?: number | null;
  readonly discoveredCount?: number;
  readonly expectedPages?: number | null;
  readonly fetchedPages?: number;
  readonly duplicateIds?: number;
  /** 有界重复样本，仅包含公开职位 ID 和页码，不保存官网正文。 */
  readonly duplicateJobSamples?: readonly {
    readonly id: string;
    readonly pages: readonly number[];
  }[];
  readonly recheckedPages?: readonly number[];
  readonly totalChanged?: boolean;
  /** 官网完整列表的逐页证据，渠道筛选不改变这里的数值。 */
  readonly pageCounts?: readonly {
    readonly page: number;
    readonly total: number;
    readonly returned: number;
    readonly duplicateIds: number;
  }[];
  /** 已知但不属于目标招聘类型的记录数，不计入目标职位发现数。 */
  readonly skippedRecruitmentType?: number;
}

/** 来源适配器使用的类型约束。 */
export type DiscoveryEvent =
  | {
      readonly type: 'job';
      readonly job: DiscoveredJob;
      /** 发现时已核实的渠道，用于在正文校验之前分流。 */
      readonly category?: 'internship' | 'campus' | 'social' | null;
    }
  | {
      readonly type: 'page';
      readonly page: number;
      readonly discoveredCount: number;
    }
  | {
      readonly type: 'complete';
      readonly coverage: DiscoveryCoverage;
      readonly cursor: unknown;
      readonly pages: number;
      readonly discoveredCount: number;
      readonly diagnostics?: DiscoveryDiagnostics;
    };

/** 来源适配器使用的数据结构或契约。 */
export interface SourceRequestContext<TConfig> {
  readonly sourceId: JobSourceId;
  readonly companyId: CompanyId;
  readonly requestId: string;
  readonly config: TConfig;
  readonly signal: AbortSignal;
  readonly timeoutMs: number;
  readonly http: SourceHttpClient;
  readonly page?: SourcePageClient;
}

/** 来源适配器使用的数据结构或契约。 */
export interface DiscoverContext<TConfig> extends SourceRequestContext<TConfig> {
  readonly cursor: unknown;
  /** 仅用于已验证的官网职类查询，空缺表示原始全量入口。 */
  readonly categoryIds?: readonly string[];
}

/** 来源适配器使用的数据结构或契约。 */
export interface RawJobInput<TDetail = unknown> {
  readonly discovered: DiscoveredJob;
  readonly detail: TDetail | null;
}

/** 来源适配器使用的数据结构或契约。 */
export interface NormalizedSourceJob {
  readonly job: NormalizedJob;
  readonly provenance: Readonly<Record<string, string>>;
  readonly sourcePrivateJson: Readonly<Record<string, unknown>>;
  /** 来源已核对职位身份并确认官网只提供无内容占位，本次只记观察。 */
  readonly missingOfficialBody?: true;
}

/** 来源探活结果 Schema。 */
export const sourceHealthSchema = z
  .object({
    status: z.enum(['healthy', 'degraded', 'unhealthy']),
    checkedAt: z.number().int().nonnegative(),
    latencyMs: z.number().int().nonnegative(),
    signals: z.array(
      z
        .object({
          key: z.string().min(1),
          ok: z.boolean(),
          diagnostic: z.string().max(240).nullable(),
        })
        .strict(),
    ),
    errorCategory: z
      .enum([
        'temporary',
        'rate_limited',
        'not_found',
        'access_blocked',
        'parse_changed',
        'invalid_config',
      ] satisfies readonly SourceErrorCategory[])
      .nullable(),
  })
  .strict();

/** 来源适配器使用的类型约束。 */
export type SourceHealth = z.infer<typeof sourceHealthSchema>;

/** 来源适配器使用的数据结构或契约。 */
export interface JobSourceAdapter<TConfig = unknown, TDetail = unknown> {
  readonly metadata: SourceMetadata;
  /** 门户静态字典，缺省时只执行本地筛选。 */
  readonly categories?: readonly OfficialCategory[];
  /** 仅声明请求父节点可同时命中本节点的官网层级。 */
  readonly categoryAncestors?: (id: string) => readonly string[];
  /** 官网筛选键须能跨页复用。多值仅适用于官网按任一分类命中的列表。 */
  readonly categoryId?: (raw: unknown) => string | readonly string[] | null;
  /** 官网只支持单选时，不能截断多个候选分类或把它们拼成一个值。 */
  readonly singleCategoryOnly?: true;
  /** 列表已包含完整归类证据时，返回与最终标准化相同的大类。 */
  readonly listFamily?: (raw: unknown) => CanonicalJobFamily | null;
  /** 必需详情前可核实的列表证据。只有官网修改时间已计入列表哈希才允许跨日复用。 */
  readonly detailEvidence?: (raw: unknown) => {
    readonly locations: readonly string[];
    readonly hasUpdateTime: boolean;
  };
  readonly configSchema: z.ZodType<TConfig>;
  discover(context: DiscoverContext<TConfig>): AsyncIterable<DiscoveryEvent>;
  fetchDetail?: (job: DiscoveredJob, context: SourceRequestContext<TConfig>) => Promise<TDetail>;
  /** 必需详情已校验身份与结构，但官网未提供正文时仅登记已见，不构造占位职位。 */
  hasMissingOfficialBody?(detail: TDetail): boolean;
  normalize(
    input: RawJobInput<TDetail>,
    context: Pick<SourceRequestContext<TConfig>, 'sourceId' | 'companyId' | 'config'>,
  ): Promise<NormalizedSourceJob>;
  healthCheck(context: SourceRequestContext<TConfig>): Promise<SourceHealth>;
}

/** 官网分类。空数组表示无法拆分的综合桶，必须随任一目标一同查询。 */
export type OfficialCategory = readonly [
  id: string,
  name: string,
  family: CanonicalJobFamily | readonly CanonicalJobFamily[],
  direction?: CanonicalJobSubfamily | undefined,
  responseKey?: string,
];
