import { parseNormalizedJob } from '@jobhunter/recruitment/domain';
import {
  SourceError,
  PageBoundary,
  type JobSourceAdapter,
  type SourceRequestContext,
} from '@jobhunter/recruitment/source-contracts';
import {
  canonicalizeJobTaxonomy,
  normalizeJobTaxonomy,
} from '../../shared/normalization/job-taxonomy.js';
import {
  mihoyoConfigSchema,
  parseMihoyoDetail,
  type MihoyoDetail,
  mihoyoRequest,
  mihoyoSites,
  mihoyoUrl,
  parseMihoyoJob,
  parseMihoyoPage,
  type MihoyoConfig,
  type MihoyoKey,
} from './protocol.js';

/** 校园官网职能复选框值。不能按数组下标或分类名称相似度猜测新 ID。 */
const competencies = new Map([
  ['程序&技术类', '1'],
  ['美术&表现类', '2'],
  ['产品策划类', '3'],
  ['质量管理类', '4'],
  ['运营类', '5'],
  ['市场&商务类', '6'],
  ['综合类', '7'],
  ['国际化类', '8'],
]);

/** 三分区共享 HTTP 协议，但保持独立的来源身份、分页和缺失状态。 */
export function createMihoyoAdapter(key: MihoyoKey): JobSourceAdapter<MihoyoConfig, MihoyoDetail> {
  const site = mihoyoSites[key];
  /** 所有请求经过来源 HTTP 限流门；无浏览器 fallback 或自动认证。 */
  const read = async (
    context: SourceRequestContext<MihoyoConfig> & { categoryIds?: readonly string[] },
    page: number,
  ): Promise<ReturnType<typeof parseMihoyoPage>> =>
    parseMihoyoPage(
      (
        await context.http.request(
          mihoyoRequest(key, context, page, undefined, context.categoryIds),
        )
      ).body,
      key,
      page,
    );
  return {
    metadata: {
      key,
      version: '1.0.0',
      company: { slug: 'mihoyo', name: '米哈游' },
      recruitmentType: site.channel === 'intern' ? 'mixed' : site.channel,
      canonicalEntryUrl: mihoyoUrl(key),
      officialHosts: ['jobs.mihoyo.com', 'ats.openout.mihoyo.com'],
      capabilities: { detail: 'required', pagination: 'page', transport: 'json' },
      defaultRateLimit: { requestsPerMinute: 12, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: mihoyoConfigSchema,
    ...(site.hireType === 1
      ? {
          categoryId: (raw: unknown) =>
            competencies.get(parseMihoyoJob(raw, key).competencyType) ?? null,
        }
      : {}),
    listFamily(raw) {
      if (key !== 'mihoyo.intern') return null;
      const job = parseMihoyoJob(raw, key);
      if (!competencies.has(job.competencyType)) return null;
      return canonicalizeJobTaxonomy({
        title: job.title,
        department: null,
        ...normalizeJobTaxonomy(`${job.competencyType} ${job.title}`),
      }).jobFamily;
    },
    async *discover(context) {
      // 1、官网总数用于显式采样；顺序同步按实际短页确认结束。
      const first = await read(context, 1);
      const total = first.total;
      const expectedPages = Math.max(1, Math.ceil(total / context.config.pageSize));
      const maximum = context.config.maximumPages;
      const sampled =
        context.config.pageSampling === 'first-last' && expectedPages > maximum && maximum >= 2;
      const numbers = sampled
        ? [1, ...(maximum >= 3 ? [Math.ceil(expectedPages / 2)] : []), expectedPages]
        : Array.from({ length: maximum }, (_, i) => i + 1);
      const ids = new Set<string>();
      let duplicateIds = 0;
      let totalChanged = false;
      let invalid = false;
      const boundary = new PageBoundary();
      let stalled = false;
      let terminal = false;
      let fetchedPages = 0;
      // 2、逐页串行检查真实边界；异常记录不能通过去重掩盖完整性缺口。
      for (const page of numbers) {
        if (context.signal.aborted)
          throw new SourceError('temporary', 'Mihoyo discovery was aborted.');
        const value = page === 1 ? first : await read(context, page);
        totalChanged ||= value.total !== total;
        invalid ||= value.records.length > context.config.pageSize;
        fetchedPages += 1;
        for (const job of value.records) {
          if (ids.has(job.id)) {
            duplicateIds += 1;
            continue;
          }
          ids.add(job.id);
          yield {
            type: 'job',
            job: { externalJobId: job.id, sourceUrl: mihoyoUrl(key, job.id), raw: job },
          };
        }
        yield { type: 'page', page, discoveredCount: ids.size };
        if (sampled) continue;
        const step = boundary.advance(
          value.records.map((row) => row.id),
          context.config.pageSize,
        );
        terminal = step === 'terminal';
        stalled = step === 'pagination_not_advanced';
        if (step !== 'next') break;
      }
      const reason = stalled
        ? 'pagination_not_advanced'
        : invalid
          ? 'invalid_page_boundary'
          : sampled
            ? 'sampled_pages'
            : !terminal
              ? 'maximum_pages_reached'
              : null;
      yield {
        type: 'complete',
        coverage: reason ? 'partial' : 'complete',
        cursor: null,
        pages: fetchedPages,
        discoveredCount: ids.size,
        diagnostics: {
          reason,
          retryable: false,
          absenceReliable:
            reason === null && duplicateIds === 0 && !totalChanged && ids.size === total,
          expectedCount: total,
          discoveredCount: ids.size,
          expectedPages,
          fetchedPages,
          duplicateIds,
          totalChanged,
        },
      };
    },
    async fetchDetail(job, context) {
      // 1、列表身份不能被调用方篡改；2、真实详情在应用事务之外取得。
      const listed = parseMihoyoJob(job.raw, key);
      if (listed.id !== job.externalJobId)
        throw new SourceError('parse_changed', 'Mihoyo discovered identity differs.');
      return parseMihoyoDetail(
        (await context.http.request(mihoyoRequest(key, context, 1, listed.id))).body,
        key,
        listed.id,
      );
    },
    hasMissingOfficialBody(detail) {
      return !detail.description && !detail.jobRequire;
    },
    normalize(input, context) {
      // 1、重新校验详情身份与正文；2、保留实际段落，合写时不追加空标题。
      const job = parseMihoyoDetail(
        { code: 0, success: true, data: input.detail },
        key,
        input.discovered.externalJobId,
      );
      const taxonomy = normalizeJobTaxonomy(`${job.competencyType} ${job.title}`);
      const url = mihoyoUrl(key, job.id);
      return Promise.resolve({
        job: parseNormalizedJob({
          companyId: context.companyId,
          sourceId: context.sourceId,
          externalJobId: job.id,
          title: job.title,
          department: null,
          jobFamily: taxonomy.jobFamily,
          jobSubfamily: taxonomy.jobSubfamily,
          recruitmentCategory: site.channel === 'intern' ? 'internship' : site.channel,
          locations: [...new Set(job.addressDetailList.map((v) => v.addressDetail))],
          employmentType: job.jobNature,
          experienceText: null,
          educationText: null,
          description:
            job.description && job.jobRequire
              ? `工作职责\n${job.description}\n\n任职要求\n${job.jobRequire}`
              : job.description || job.jobRequire,
          detailUrl: url,
          applyUrl: url,
          publishedAt: null,
        }),
        provenance: {
          title: '$.title',
          description: [
            ...(job.description ? ['$.description'] : []),
            ...(job.jobRequire ? ['$.jobRequire'] : []),
          ].join(' + '),
          locations: '$.addressDetailList[].addressDetail',
          recruitmentCategory: '$.hireType + $.jobNatureId',
        },
        sourcePrivateJson: {},
      });
    },
    async healthCheck(context) {
      const start = Date.now();
      try {
        const value = await read(context, 1);
        const ok = value.records.length > 0;
        return {
          status: ok ? 'healthy' : 'degraded',
          checkedAt: Date.now(),
          latencyMs: Date.now() - start,
          signals: [
            { key: 'public_list', ok, diagnostic: ok ? null : 'No jobs or incomplete first page.' },
          ],
          errorCategory: null,
        };
      } catch (error) {
        const e =
          error instanceof SourceError
            ? error
            : new SourceError('temporary', 'Mihoyo health check failed.');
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
