import { z } from 'zod';
import { parseNormalizedJob } from '@jobhunter/recruitment/domain';
import {
  SourceError,
  PageBoundary,
  canonicalizeOfficialUrl,
  type JobSourceAdapter,
  type SourceRequestContext,
} from '@jobhunter/recruitment/source-contracts';
import { normalizeJobTaxonomy } from '../normalization/job-taxonomy.js';
import type { InlineJobFields } from '../paged-json/adapter.js';
import type { SourceChannel } from '../../catalog/types.js';

/** 有界采样不影响生产默认分页；任何截断都禁止缺失推断。 */
export const requiredJsonConfigSchema = z
  .object({ maximumPages: z.number().int().min(1).max(1000).default(1000) })
  .strict();
/** required JSON 来源的分页预算。 */
export type RequiredJsonConfig = z.infer<typeof requiredJsonConfigSchema>;
/** 摘要可保留已核实的归类字段；完整正文由详情端口负责。 */
export interface RequiredJsonSummary {
  id: string;
  category: 'internship' | 'campus' | 'social';
  direction?: string;
  family?: string;
}
/** 各官网保留独立响应校验，共享串行分页和必需详情生命周期。 */
export interface RequiredJsonProtocol {
  company: { slug: string; name: string };
  /** 同渠道拥有其他独立物理分区时，使用该来源的注册键。 */
  key?: string;
  channel: SourceChannel;
  entryUrl: string;
  hosts: string[];
  pageSize: number;
  /** 共享门户详情明确给出用工类型时，以职位级官方分类为准。 */
  detailCategory?: boolean;
  /** 官网显式确认零岗位响应时，空列表同样证明渠道可用。 */
  allowEmptyList?: boolean;
  /** 一轮只解析一次官网分类字典，未匹配时保留全量入口。 */
  resolveCategories?(
    context: SourceRequestContext<RequiredJsonConfig>,
    keys: readonly string[],
  ): Promise<readonly string[]>;
  /** pageSize 从请求初值起步，后续使用首个有效响应确认的容量。 */
  readPage(
    context: SourceRequestContext<RequiredJsonConfig>,
    page: number,
    pageSize: number,
    categoryIds?: readonly string[],
  ): Promise<{
    records: RequiredJsonSummary[];
    total: number | null;
    pageSize?: number;
    hasNext?: boolean;
  }>;
  readDetail(
    context: SourceRequestContext<RequiredJsonConfig>,
    id: string,
  ): Promise<InlineJobFields>;
  detailUrl(id: string): string;
}
/** 边界失败统一转为解析错误，不回显原始响应或上游敏感信息。 */
export function parsePublic<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new SourceError('parse_changed', 'Official recruitment response changed.');
  return r.data;
}
/** 公开 JSON 成功状态必须显式成立，错误响应不能伪装成零岗位。 */
export function publicData(value: unknown): unknown {
  const e = parsePublic(z.object({ code: z.number(), data: z.unknown() }), value);
  if (e.code !== 0)
    throw new SourceError(
      e.code === 4001 ? 'access_blocked' : 'parse_changed',
      'Official recruitment request failed.',
    );
  return e.data;
}
/** 同步工作流先发现摘要，再经 required 详情取得正文；网络访问均在事务之外。 */
export function createRequiredJsonAdapter(
  p: RequiredJsonProtocol,
): JobSourceAdapter<RequiredJsonConfig, InlineJobFields> {
  const category = p.channel === 'intern' ? 'internship' : p.channel;
  const check = (fields: InlineJobFields, id: string): InlineJobFields => {
    if (
      fields.externalJobId !== id ||
      (p.detailCategory
        ? fields.recruitmentCategory === undefined
        : fields.recruitmentCategory !== category) ||
      !fields.description.trim()
    )
      throw new SourceError(
        'parse_changed',
        'Official job detail identity, category or content differs.',
      );
    return fields;
  };
  return {
    metadata: {
      key: p.key ?? `${p.company.slug}.${p.channel}`,
      version: '1.0.0',
      company: p.company,
      recruitmentType: p.channel === 'social' ? 'social' : 'campus',
      canonicalEntryUrl: p.entryUrl,
      officialHosts: p.hosts,
      capabilities: { detail: 'required', pagination: 'page', transport: 'json' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: requiredJsonConfigSchema,
    async *discover(context) {
      const categories =
        context.categoryIds && p.resolveCategories
          ? await p.resolveCategories(context, context.categoryIds)
          : context.categoryIds;
      const seen = new Set<string>();
      let count = 0;
      let total: number | null = null;
      let duplicates = 0;
      let changed = false;
      let terminal = false;
      let fetched = 0;
      const boundary = new PageBoundary();
      let stalled = false;
      let capacity: number | null = null;
      // 1、保留全部列表计数；2、类型筛选后才发布摘要；3、短页确认结束，重复满页停止。
      for (let page = 1; page <= context.config.maximumPages; page++) {
        if (context.signal.aborted) throw new SourceError('temporary', 'Discovery was aborted.');
        const result = await p.readPage(context, page, capacity ?? p.pageSize, categories);
        fetched++;
        // 以官网回显容量为准；同轮容量改变会改变页偏移，不能继续声称分页完整。
        const pageSize: number = result.pageSize ?? capacity ?? p.pageSize;
        capacity ??= pageSize;
        if (
          !Number.isSafeInteger(pageSize) ||
          pageSize <= 0 ||
          pageSize !== capacity ||
          result.records.length > pageSize
        )
          throw new SourceError('parse_changed', 'Official page capacity differs.');
        // 官网声明总数只用于诊断与缺失推断，不用于计算发现数或决定何时停止翻页。
        if (page === 1) total = result.total;
        changed ||= total !== result.total;
        for (const row of result.records) {
          if (seen.has(row.id)) {
            duplicates++;
            continue;
          }
          seen.add(row.id);
          if (row.category !== category) continue;
          count++;
          yield {
            type: 'job',
            job: {
              externalJobId: row.id,
              sourceUrl: canonicalizeOfficialUrl(p.detailUrl(row.id), p.hosts),
              raw: row,
            },
          };
        }
        yield { type: 'page', page, discoveredCount: count };
        const step = boundary.advance(
          result.records.map((r) => r.id),
          pageSize,
          result.hasNext,
        );
        if (step === 'terminal') {
          terminal = true;
          break;
        }
        if (step !== 'next') {
          stalled = true;
          break;
        }
      }
      const reason = stalled
        ? 'pagination_not_advanced'
        : terminal
          ? null
          : 'maximum_pages_reached';
      yield {
        type: 'complete',
        coverage: reason ? 'partial' : 'complete',
        cursor: null,
        pages: fetched,
        discoveredCount: count,
        diagnostics: {
          reason,
          retryable: false,
          expectedCount: total,
          fetchedPages: fetched,
          discoveredCount: count,
          duplicateIds: duplicates,
          totalChanged: changed,
          absenceReliable: terminal && !stalled && !duplicates && !changed && seen.size === total,
        },
      };
    },
    async fetchDetail(job, context) {
      return check(await p.readDetail(context, job.externalJobId), job.externalJobId);
    },
    normalize(input, context) {
      if (!input.detail)
        throw new SourceError('parse_changed', 'Official full detail is required.');
      const f = check(input.detail, input.discovered.externalJobId);
      const taxonomy = normalizeJobTaxonomy(f.taxonomyText ?? f.title);
      const url = canonicalizeOfficialUrl(f.detailUrl, p.hosts);
      return Promise.resolve({
        job: parseNormalizedJob({
          companyId: context.companyId,
          sourceId: context.sourceId,
          externalJobId: f.externalJobId,
          title: f.title,
          department: f.department ?? null,
          jobFamily: taxonomy.jobFamily,
          jobSubfamily: taxonomy.jobSubfamily,
          recruitmentCategory: p.detailCategory ? (f.recruitmentCategory ?? null) : category,
          locations: [...(f.locations ?? [])],
          employmentType: f.employmentType ?? null,
          experienceText: f.experienceText ?? null,
          educationText: f.educationText ?? null,
          description: f.description,
          detailUrl: url,
          applyUrl: url,
          publishedAt: null,
        }),
        provenance: f.provenance ?? {},
        sourcePrivateJson: {},
        ...(f.missingOfficialBody ? { missingOfficialBody: true as const } : {}),
      });
    },
    async healthCheck(context) {
      const start = Date.now();
      try {
        const page = await p.readPage(context, 1, p.pageSize);
        return {
          status: page.records.length || p.allowEmptyList ? 'healthy' : 'degraded',
          checkedAt: Date.now(),
          latencyMs: Date.now() - start,
          signals: [{ key: 'public_list', ok: true, diagnostic: null }],
          errorCategory: null,
        };
      } catch (error) {
        const e =
          error instanceof SourceError
            ? error
            : new SourceError('temporary', 'Public list request failed.');
        return {
          status: 'unhealthy',
          checkedAt: Date.now(),
          latencyMs: Date.now() - start,
          signals: [{ key: 'public_list', ok: false, diagnostic: e.safeDiagnostic }],
          errorCategory: e.category,
        };
      }
    },
  };
}
