export * from './catalog.js';
import type { PlatformMode } from './definition.js';

/** 平台失败分类不把未知业务码等同于登录失效。 */
export type PlatformErrorCategory =
  | 'access_blocked'
  | 'rate_limited'
  | 'upstream_error'
  | 'parse_changed'
  | 'network_error'
  | 'session_unavailable';

/** 解析失败可携带原响应中允许持久化的列表位置和身份对照。 */
export interface PlatformErrorEvidence {
  readonly verificationMethod?: 'sms';
  readonly httpStatus?: number;
  readonly pageIndex?: number;
  readonly rowCount?: number;
  readonly rowIndex?: number;
  readonly seenCount?: number;
  readonly externalJobId?: string;
  readonly previousInternalId?: string;
  readonly receivedInternalId?: string;
  readonly linkIssue?: 'invalid_url' | 'other_origin' | 'query_or_fragment' | 'unsupported_path';
}

/** 仅暴露脱敏代码，禁止携带平台原始响应、请求地址或凭据。 */
export class PlatformError extends Error {
  public constructor(
    public readonly category: PlatformErrorCategory,
    public readonly businessCode: number | null = null,
    public readonly reason: string | null = null,
    public readonly evidence?: PlatformErrorEvidence,
    /** 插件确认当前详情仍有恢复上下文时设置，仅供当前进程决定是否保留工作集。 */
    public readonly recovery?: 'check_context',
  ) {
    super(
      `Platform request failed: ${category}${businessCode === null ? '' : ` (${String(businessCode)})`}`,
    );
    this.name = 'PlatformError';
  }
}

/** 区分传输层状态和平台响应体中的业务码。 */
export function platformHttpError(
  category: PlatformErrorCategory,
  status: number | null | undefined,
  reason?: string,
): PlatformError {
  if (status === null || status === undefined) return new PlatformError(category, null, reason);
  return new PlatformError(category, null, reason, { httpStatus: status });
}

/** 官网明确暂停该职位，本条没有可入库详情，批次可继续。 */
export class PlatformJobPaused extends PlatformError {
  public constructor() {
    super('upstream_error', null, 'job_paused', { httpStatus: 200 });
  }
}

/** 仅插件已核对身份且能继续使用当前会话时，才可隔离单条正文异常。 */
export class PlatformJobParseError extends PlatformError {
  declare readonly reason: 'detail_description_format';
  public constructor(reason: 'detail_description_format') {
    super('parse_changed', null, reason);
  }
}

/** 列表没有公司 ID，详情也无法确认同一公司。批次可跳过此职位。 */
export class PlatformCompanyIdentityUnavailable extends PlatformError {
  public constructor() {
    super('parse_changed', null, 'detail_company_identity_unavailable', { httpStatus: 200 });
  }
}

/** 页面歧义只返回非敏感 ID 与固定标签，不暴露页面 URL、标题或登录上下文。 */
export class PlatformTargetSelectionRequired extends PlatformError {
  public constructor(public readonly targets: readonly { id: string; label: string }[]) {
    super('session_unavailable', null, 'target_selection_required');
  }
}

/** 列表候选是尚未取得必需正文的摘要，不冒充正式职位。 */
export interface PlatformCandidate {
  readonly externalJobId: string;
  /** 搜索列表暂缺公司 ID 时为空，正式详情必须补齐。 */
  readonly externalCompanyId: string;
  readonly title: string;
  readonly company: string;
  readonly city: string;
  readonly salary: string;
  readonly experience: string;
  readonly education: string;
  readonly sourceUrl: string;
}

/** 列表排除项也保留公开标识。链接未通过平台校验时不能传入原始地址。 */
export type PlatformListJob = Pick<PlatformCandidate, 'externalJobId' | 'title' | 'company'> & {
  readonly sourceUrl?: string | undefined;
};

/** 原始行号和词序从 1 开始。保留项传回同一个候选对象，便于后续跳过时关联原位置。 */
export type PlatformRowObserver = (
  job: PlatformListJob,
  position: number,
  reason?: 'missing_company' | 'duplicate',
  keywordNumber?: number,
) => void;

/** 只供当前候选复用判断，内部编号不随批次结果公开，发布时间不可当更新时间。 */
export interface PlatformDetailEvidence {
  readonly internalId?: string;
  readonly updatedAt?: number;
  readonly inline?: boolean;
}

/** 详情身份与列表核对后，才允许交给正式职位写入流程。 */
export interface PlatformJobDetail extends PlatformCandidate {
  readonly description: string;
  /** 列表未给出公司编号时，仅在同一结构化详情内已核对公司名称与规范链接后设置。 */
  readonly companyVerifiedFromDetail?: true;
  /** 来源明确提供的发布时间，单位为 UTC 毫秒。 */
  readonly publishedAt?: number;
}

/** BOSS、智联和前程无忧的单会话页数预算。猎聘按职位数量单独计算。 */
export const platformSessionPageLimit = 20;

/** 一批推荐不是来源完整快照，不提供 complete 覆盖标志。 */
export interface PlatformBatch {
  readonly candidates: readonly PlatformCandidate[];
  readonly hasMore: boolean;
  /** 官网还有下一页，但当前会话没有继续读取的容量。 */
  readonly capacityReached?: boolean;
  /** 去重与排除前的网站实际返回条数，省略时由本页候选和缺身份数量还原。 */
  readonly receivedCount?: number;
  /** 资料搜索的词级批次摘要，不包含认证或私有游标。 */
  readonly searchBatches?: readonly {
    readonly keyword: string;
    readonly count: number;
    readonly hasMore: boolean;
  }[];
  /** 缺少可靠公司身份而未进入候选集的条目数，不代表来源末页。 */
  readonly skippedMissingCompanyId?: number;
}

/** 连接基础设施对应用暴露的能力，不携带任何凭据。 */
export interface PlatformSession {
  /** 只校验上下文；自动模式可在原期限内持续只读观察，不刷新或发职位请求。 */
  resume?(signal: AbortSignal, options?: PlatformResumeOptions): Promise<void>;
  /** 仅通知底层连接关闭；订阅时已关闭须立即通知，返回函数用于释放监听。 */
  onDisconnected?(listener: () => void): () => void;
  readNext(signal: AbortSignal, observe?: PlatformRowObserver): Promise<PlatformBatch>;
  /** 仅读取本批内存中的身份和时效证据，不发起网络操作。 */
  detailEvidence?(externalJobId: string): PlatformDetailEvidence;
  readDetail(externalJobId: string, signal: AbortSignal): Promise<PlatformJobDetail>;
  /** 跨关键词身份已去重时释放本批重复候选，不发详情请求。 */
  discardDetail?(externalJobId: string): void;
  /** 整轮结束时等待自建页面清理。异常仅用于识别需要交给用户的验证页。 */
  release?(error?: unknown): Promise<void>;
  disconnect(): void;
}

/** 恢复观察选项；仅传递固定状态，不向应用暴露浏览器认证数据。 */
export interface PlatformResumeOptions {
  readonly waitForChange?: boolean;
  readonly onContextCheck?: (state: 'unchanged' | 'updated') => void;
}

/** 用户明确选择本机浏览器实例和页面后，才能借用会话。 */
export interface PlatformSessionProvider {
  connect(
    input: {
      readonly portFile?: string | undefined;
      readonly targetId?: string | undefined;
      /** BOSS 与猎聘默认使用浏览器，独立 HTTP 仅显式选择。 */
      readonly acquisitionMode?: PlatformMode | undefined;
      /** 单个词的非敏感搜索条件；认证字段只能来自浏览器内存。 */
      readonly search?: { readonly keyword: string; readonly city: string } | undefined;
      /** 同轮任一页面迟发的访问限制须打断其他关键词的等待，作用域仅限本次内存会话。 */
      readonly roundGate?: AbortController;
    },
    signal: AbortSignal,
  ): Promise<PlatformSession>;
}
