import { z } from 'zod';
import { convertUsageCost } from './currency.js';
export { convertUsageCost } from './currency.js';
import type { ModelBilling } from '../contracts/model-usage.js';

/** 单个持久化请求；状态仅表示所属 Agent 运行，不代表 HTTP 请求结果。 */
export interface UsageCall extends ModelBilling {
  id: string;
  agent: string;
  status: string;
  requestState?: 'running' | 'completed';
}
/** 外部筛选边界；币种仅控制换汇显示，不参与请求筛选。 */
export const usageFilterSchema = z.object({
  range: z.enum(['today', '24h', '7d', '14d', '30d', 'all']).catch('today'),
  application: z.string().max(100).catch(''),
  model: z.string().max(200).catch(''),
  provider: z.string().max(300).catch(''),
  statusCode: z
    .string()
    .regex(/^(?:[1-5][0-9]{2}|unknown)?$/)
    .catch(''),
  status: z.enum(['', 'running', 'succeeded', 'failed', 'cancelled']).catch(''),
  currency: z.enum(['USD', 'CNY']).catch('USD'),
  bucket: z.coerce.number().int().nonnegative().optional().catch(undefined),
  page: z.coerce.number().int().positive().max(1000000).catch(1),
});
/** 统计只消费这些数值和维度，价格明细与诊断只用于当前页。 */
export type UsageMeasure = Pick<
  UsageCall,
  | 'requestedAt'
  | 'model'
  | 'requestState'
  | 'statusCode'
  | 'transportError'
  | 'firstTokenMs'
  | 'durationMs'
  | 'uncachedInputTokens'
  | 'inputTokens'
  | 'outputTokens'
  | 'cacheReadTokens'
  | 'cacheWriteTokens'
  | 'totalCostMicros'
  | 'currency'
> & { provider: string | null };

/** 筛选和账本时间窗共同决定可见记录，时段钻取只收窄明细查询。 */
export interface UsageScope {
  start: number;
  end: number;
  filters?: Pick<
    UsageReport['filters'],
    'application' | 'provider' | 'model' | 'statusCode' | 'status'
  >;
}

/** 所有同步投影来自同一只读快照，明细和统计使用相同的可见性条件。 */
export interface UsageRepository {
  snapshot<T>(end: number, read: (revision: string | null) => T): T;
  dimensions(
    start: number,
    end: number,
  ): Iterable<{
    application: string;
    provider: string | null;
    model: string;
    statusCode: number | null;
    earliest: number;
  }>;
  measures(scope: UsageScope): Iterable<UsageMeasure>;
  page(scope: UsageScope, offset: number, limit: number): UsageCall[];
  legacyRuns(start: number, end: number): number;
}

/** 请求聚合；金额和 Tokens 的未知计数随结果返回，不冒充零消费。 */
export interface UsageTotals {
  requests: number;
  tokens: number;
  /** 按显示币种换算的已知费用合计，全部未定价时为空。 */
  cost: number | null;
  costByCurrency: Partial<Record<ModelBilling['currency'], number | null>>;
  input: number;
  output: number;
  cacheRead: number;
  cacheInput: number;
  unknownTokens: number;
  unpriced: number;
  unknownCache: number;
  successful: number;
  knownStatus: number;
  uncached: number;
  cacheWrite: number;
  unknownCacheWrite: number;
  unknownOutput: number;
  unknownUncached: number;
  firstTokenMs: number | null;
  outputTokensPerSecond: number | null;
}
/** 分位数与加权速度的中间状态仅存在服务端，不发送逐请求样本到浏览器。 */
interface Accumulator extends UsageTotals {
  firstTokens: number[];
  generationTokens: number;
  generationMs: number;
}
/** 创建空聚合，也用于没有请求的时间桶。 */
function empty(): Accumulator {
  return {
    requests: 0,
    tokens: 0,
    cost: 0,
    costByCurrency: {},
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheInput: 0,
    unknownTokens: 0,
    unpriced: 0,
    unknownCache: 0,
    successful: 0,
    knownStatus: 0,
    uncached: 0,
    cacheWrite: 0,
    unknownCacheWrite: 0,
    unknownOutput: 0,
    unknownUncached: 0,
    firstTokenMs: null,
    outputTokensPerSecond: null,
    firstTokens: [],
    generationTokens: 0,
    generationMs: 0,
  };
}
/** 输入包含缓存读写；金额只累加已有快照，不重新定价。 */
function add(total: Accumulator, call: UsageMeasure): void {
  total.requests++;
  if (call.requestState !== 'running' && (call.statusCode != null || call.transportError)) {
    total.knownStatus++;
    if (
      call.statusCode != null &&
      call.statusCode >= 200 &&
      call.statusCode < 300 &&
      !call.transportError
    ) {
      total.successful++;
      if (call.firstTokenMs != null) {
        total.firstTokens.push(call.firstTokenMs);
        const generation = (call.durationMs ?? 0) - call.firstTokenMs;
        if ((call.outputTokens ?? 0) >= 100 && generation > 0) {
          total.generationTokens += call.outputTokens ?? 0;
          total.generationMs += generation;
        }
      }
    }
  }
  total.uncached += call.uncachedInputTokens ?? 0;
  if (call.uncachedInputTokens === null) total.unknownUncached++;
  if (call.outputTokens === null) total.unknownOutput++;
  total.cacheWrite += call.cacheWriteTokens ?? 0;
  if (call.cacheWriteTokens === null) total.unknownCacheWrite++;
  total.input += call.inputTokens ?? 0;
  total.output += call.outputTokens ?? 0;
  total.tokens += (call.inputTokens ?? 0) + (call.outputTokens ?? 0);
  if (call.inputTokens === null || call.outputTokens === null) total.unknownTokens++;
  if (call.totalCostMicros === null) {
    total.unpriced++;
    total.costByCurrency[call.currency] ??= null;
  } else {
    total.costByCurrency[call.currency] =
      (total.costByCurrency[call.currency] ?? 0) + call.totalCostMicros;
  }
  if (call.cacheReadTokens === null || call.inputTokens === null) total.unknownCache++;
  else {
    total.cacheRead += call.cacheReadTokens;
    total.cacheInput += call.inputTokens;
  }
}
/** 去除中间样本；首字取中位数，速度按时间加权，避免短请求放大均值。 */
function summarize(
  value: Accumulator,
  currency: ModelBilling['currency'],
  rate: number,
): UsageTotals {
  const { firstTokens, generationTokens, generationMs, ...total } = value;
  const costs = (['USD', 'CNY'] as const)
    .filter((source) => total.costByCurrency[source] != null)
    .map((source) => convertUsageCost(total.costByCurrency[source] ?? 0, source, currency, rate));
  total.cost = costs.length
    ? costs.reduce((sum, cost) => sum + cost, 0)
    : total.requests
      ? null
      : 0;
  firstTokens.sort((a, b) => a - b);
  const middle = Math.floor(firstTokens.length / 2);
  total.firstTokenMs = firstTokens.length
    ? ((firstTokens[middle] ?? 0) + (firstTokens[Math.floor((firstTokens.length - 1) / 2)] ?? 0)) /
      2
    : null;
  total.outputTokensPerSecond = generationMs ? (generationTokens * 1000) / generationMs : null;
  return total;
}
/** 页面只读结果；仅当前页请求传往浏览器，总计不受分页影响。 */
export interface UsageReport {
  /** 本报告使用的美元兑人民币汇率，仅用于显示，不改写历史账单。 */
  usdToCnyRate: number;
  filters: z.infer<typeof usageFilterSchema>;
  start: number;
  end: number;
  legacyRuns: number;
  total: UsageTotals;
  /** 上海当天未加业务筛选的统计，供任务页签展示。 */
  todayTotal: UsageTotals;
  providerModels: { provider: string; models: string[] }[];
  models: string[];
  providers: string[];
  applications: string[];
  logCount: number;
  interval: number;
  statusCodes: number[];
  providerGroups: { provider: string; total: UsageTotals }[];
  groups: { model: string; total: UsageTotals }[];
  buckets: { at: number; total: UsageTotals }[];
  calls: UsageCall[];
  pages: number;
}
/** 只复用一份展示聚合，不保留请求行、首字样本、页码或诊断。 */
type UsageSummary = Omit<
  UsageReport,
  'filters' | 'end' | 'legacyRuns' | 'logCount' | 'calls' | 'pages'
>;

/** 上海自然日零点，摘要与报告共享日期边界。 */
function shanghaiMidnight(at: number): number {
  const offset = 8 * 3600000;
  return Math.floor((at + offset) / 86400000) * 86400000 - offset;
}
/** 聚合模型请求账本；用例仅依赖仓储端口，不加载数据库运行时。 */
export class UsageService {
  private last?: { key: string; value: UsageSummary };
  public constructor(
    private readonly repository: UsageRepository,
    private readonly usdToCnyRate = 7.2,
  ) {
    if (!Number.isFinite(usdToCnyRate) || usdToCnyRate <= 0)
      throw new TypeError('Display exchange rate must be positive and finite.');
  }
  /** 任务页签只读取今日合计，避免创建用量页的分组、趋势和分页。 */
  public today(currency: 'USD' | 'CNY', now = Date.now()): UsageTotals {
    const midnight = shanghaiMidnight(now);
    const today = empty();
    for (const call of this.repository.measures({ start: midnight, end: now + 1 }))
      add(today, call);
    return summarize(today, currency, this.usdToCnyRate);
  }
  public query(input: unknown, now = Date.now()): UsageReport {
    const filters = usageFilterSchema.parse(input);
    const end = now + 1;
    return this.repository.snapshot(end, (revision) => {
      // 1、只跨页码和钻取复用。滚动窗口随时间移出旧请求，固定窗口跨小时要补桶。
      const key =
        revision && filters.range !== '24h' && now !== shanghaiMidnight(now)
          ? JSON.stringify([
              revision,
              Math.floor(now / 3600000),
              { ...filters, page: undefined, bucket: undefined },
            ])
          : null;
      let summary: UsageSummary;
      if (key && this.last?.key === key) {
        summary = structuredClone(this.last.value);
      } else {
        summary = this.aggregate(filters, now);
        if (key) this.last = { key, value: structuredClone(summary) };
      }
      // 2、分页和历史提示始终在当前快照取值，钻取边界不能超出报告窗口。
      const start = filters.range === 'all' ? 0 : summary.start;
      const selected = summary.buckets.find((bucket) => bucket.at === filters.bucket);
      filters.bucket = selected?.at;
      const logCount = selected ? selected.total.requests : summary.total.requests;
      const pageSize = 20;
      const pages = Math.max(1, Math.ceil(logCount / pageSize));
      filters.page = Math.min(filters.page, pages);
      const logs = {
        filters,
        start: selected ? Math.max(start, selected.at) : start,
        end: selected ? Math.min(end, selected.at + summary.interval) : end,
      };
      return {
        ...summary,
        filters,
        end,
        logCount,
        pages,
        legacyRuns: this.repository.legacyRuns(start, end),
        calls: this.repository.page(logs, (filters.page - 1) * pageSize, pageSize),
      };
    });
  }

  /** 流式汇总时间范围内的指标，供列表、分组和趋势共用。 */
  private aggregate(filters: UsageReport['filters'], now: number): UsageSummary {
    // 1、按上海自然日定义窗口，不能依赖服务器所在时区。
    const day = 86400000;
    const midnight = shanghaiMidnight(now);
    const days =
      filters.range === '7d' ? 7 : filters.range === '14d' ? 14 : filters.range === '30d' ? 30 : 1;
    const end = now + 1;
    let start =
      filters.range === 'all'
        ? 0
        : filters.range === '24h'
          ? now - day
          : midnight - (days - 1) * day;
    const scope = { start, end, filters };
    const apps = new Set<string>(),
      codes = new Set<number>();
    const providerModels = new Map<string, Set<string>>();
    const allModels = new Set<string>(),
      availableModels = new Set<string>();
    let earliest = now;
    for (const item of this.repository.dimensions(start, end)) {
      earliest = Math.min(earliest, item.earliest);
      apps.add(item.application);
      if (item.statusCode !== null) codes.add(item.statusCode);
      if (filters.application && filters.application !== item.application) continue;
      allModels.add(item.model);
      if (!filters.provider || filters.provider === item.provider) availableModels.add(item.model);
      if (item.provider) {
        const names = providerModels.get(item.provider) ?? new Set<string>();
        names.add(item.model);
        providerModels.set(item.provider, names);
      }
    }
    if (filters.range === 'all') start = shanghaiMidnight(earliest);
    const applications = [...apps].sort(),
      models = [...availableModels].sort();
    const providers = [...providerModels.keys()].sort(),
      statusCodes = [...codes].sort();
    // 2、同一筛选集生成指标、分组和补零趋势；请求不重复加运行级汇总。
    const interval =
      filters.range === 'today' || filters.range === '24h'
        ? 3600000
        : day * Math.max(1, Math.ceil((now - start) / day / 366));
    const bucketStart = filters.range === '24h' ? Math.floor(start / interval) * interval : start;
    const buckets = Array.from(
      { length: Math.floor((now - bucketStart) / interval) + 1 },
      (_, i) => ({
        at: bucketStart + i * interval,
        total: empty(),
      }),
    );
    const total = empty(),
      groups = new Map<string, Accumulator>();
    const providerGroups = new Map<string, Accumulator>();
    const unfiltered =
      !filters.application &&
      !filters.provider &&
      !filters.model &&
      !filters.status &&
      !filters.statusCode;
    const today = empty();
    for (const call of this.repository.measures(scope)) {
      if (unfiltered && call.requestedAt >= midnight) add(today, call);
      add(total, call);
      const group = groups.get(call.model) ?? empty();
      add(group, call);
      groups.set(call.model, group);
      const provider = call.provider ?? '—';
      const providerTotal = providerGroups.get(provider) ?? empty();
      add(providerTotal, call);
      providerGroups.set(provider, providerTotal);
      const bucket = buckets[Math.floor((call.requestedAt - bucketStart) / interval)];
      if (bucket) add(bucket.total, call);
    }
    return {
      todayTotal: unfiltered
        ? summarize(today, filters.currency, this.usdToCnyRate)
        : this.today(filters.currency, now),
      providerModels: [
        { provider: '', models: [...allModels].sort() },
        ...providers.map((provider) => ({
          provider,
          models: [...(providerModels.get(provider) ?? [])].sort(),
        })),
      ],
      usdToCnyRate: this.usdToCnyRate,
      start,
      total: summarize(total, filters.currency, this.usdToCnyRate),
      models,
      providers,
      applications,
      interval,
      statusCodes,
      providerGroups: [...providerGroups]
        .map(([provider, value]) => ({
          provider,
          total: summarize(value, filters.currency, this.usdToCnyRate),
        }))
        .sort((a, b) => b.total.requests - a.total.requests),
      buckets: buckets.map((bucket) => ({
        at: bucket.at,
        total: summarize(bucket.total, filters.currency, this.usdToCnyRate),
      })),
      groups: [...groups]
        .map(([model, value]) => ({
          model,
          total: summarize(value, filters.currency, this.usdToCnyRate),
        }))
        .sort((a, b) => b.total.requests - a.total.requests),
    };
  }
}
