import { parseNormalizedJob } from '@jobhunter/recruitment/domain';
import { utcInstant } from '@jobhunter/common/domain';
import { normalizeJobTaxonomy } from '../../../shared/normalization/job-taxonomy.js';
import { normalizeRecruitmentCategory } from '../../../shared/normalization/recruitment-category.js';
import {
  SourceError,
  classifyStatus,
  discoverNumberedPages,
  canonicalizeOfficialUrl,
  type DiscoveryEvent,
  type DiscoveredJob,
  type SourceRequestContext,
  type JobSourceAdapter,
  type SourceHealth,
} from '@jobhunter/recruitment/source-contracts';
import { z, ZodError } from 'zod';
import {
  tencentConfigSchema,
  tencentDetailResponseSchema,
  tencentDetailSchema,
  tencentListJobSchema,
  tencentListResponseSchema,
  type TencentConfig,
  type TencentDetail,
} from './schemas.js';

/** 每条保留原始字段，身份缺失记为空位，分页仍使用原始长度。 */
const discoverySchema = tencentListResponseSchema.extend({
  Data: tencentListResponseSchema.shape.Data.extend({
    Posts: tencentListJobSchema.pick({ PostId: true }).loose().nullable().catch(null).array(),
  }),
});

const hosts = ['careers.tencent.com'] as const;
const entryUrl = 'https://careers.tencent.com/search.html';
const listEndpoint = 'https://careers.tencent.com/tencentcareer/api/post/Query';
const detailEndpoint = 'https://careers.tencent.com/tencentcareer/api/post/ByPostId';
const unavailableDetail = z.object({ Code: z.literal(500), Data: z.literal('E1005') });

/** E1005 只能触发复核，不能单独证明职位下架。 */
function isUnavailableDetail(status: number, body: unknown): boolean {
  return status === 500 && unavailableDetail.safeParse(body).success;
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function parseSource<T>(parse: () => T, diagnostic: string): T {
  try {
    return parse();
  } catch (error) {
    if (error instanceof SourceError) throw error;
    throw new SourceError('parse_changed', diagnostic, { cause: error });
  }
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function listUrl(config: TencentConfig, page: number, keyword = ''): string {
  const url = new URL(listEndpoint);
  for (const [key, value] of Object.entries({
    countryId: '',
    cityId: '',
    bgIds: '',
    productId: '',
    categoryId: '',
    parentCategoryId: '',
    attrId: '',
    keyword,
    pageIndex: String(page),
    pageSize: String(config.pageSize),
    language: config.language,
    area: 'cn',
  })) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

/** 仅用同一职位的失效标记或可验证的完整搜索结果确认下架。 */
async function confirmClosure(
  job: DiscoveredJob,
  context: SourceRequestContext<TencentConfig>,
): Promise<boolean> {
  // 1、按原职位的业务名称宽查，避免完整标题的标点或后缀导致假缺失。
  const listed = tencentListJobSchema.safeParse(job.raw);
  if (!listed.success || listed.data.PostId !== job.externalJobId) return false;
  const keyword = listed.data.RecruitPostName.split(/[-－—]/u, 1)[0]?.trim();
  if (!keyword) return false;
  const check = await context.http.request({
    sourceKey: 'tencent.social',
    requestId: `${context.requestId}:verify`,
    url: listUrl(context.config, 1, keyword),
    allowedHosts: hosts,
    signal: context.signal,
    responseType: 'json',
    timeoutMs: context.timeoutMs,
    headers: { referer: entryUrl },
  });
  const result = tencentListResponseSchema.safeParse(check.body);
  if (check.status !== 200 || !result.success) return false;
  // 2、空页、截断页、重复 ID 或无关结果都不足以证明缺失。
  const { Posts, Count } = result.data.Data;
  if (new Set(Posts.map((post) => post.PostId)).size !== Posts.length) return false;
  const current = Posts.find((post) => post.PostId === job.externalJobId);
  if (current) return current.IsValid === false;
  return Posts.length === Count && Posts.some((post) => post.RecruitPostName.includes(keyword));
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function detailUrl(externalJobId: string, language: TencentConfig['language']): string {
  const url = new URL(detailEndpoint);
  url.searchParams.set('postId', externalJobId);
  url.searchParams.set('language', language);
  return url.toString();
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function canonicalDetailUrl(externalJobId: string): string {
  return canonicalizeOfficialUrl(
    `https://careers.tencent.com/jobdesc.html?postId=${encodeURIComponent(externalJobId)}`,
    hosts,
  );
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function publishedAt(value: string | null | undefined): ReturnType<typeof utcInstant> | null {
  if (!value) return null;
  const match = /^(\d{4})年(\d{2})月(\d{2})日$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const milliseconds = Date.UTC(year, month - 1, day);
  return Number.isSafeInteger(milliseconds) && milliseconds >= 0 ? utcInstant(milliseconds) : null;
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function applyUrl(detail: Pick<TencentDetail, 'PostId' | 'RecruitPostName'>): string {
  const url = new URL('https://careers.tencent.com/resume.html');
  url.searchParams.set('operType', '3');
  url.searchParams.set('postId', detail.PostId);
  url.searchParams.set('postName', detail.RecruitPostName);
  return canonicalizeOfficialUrl(url.toString(), hosts);
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function optionalText(...values: readonly (string | null | undefined)[]): string | null {
  for (const value of values) {
    if (value?.trim()) return value;
  }
  return null;
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
export function createTencentAdapter(): JobSourceAdapter<TencentConfig, TencentDetail> {
  return {
    metadata: {
      key: 'tencent.social',
      version: '1.0.0',
      company: { slug: 'tencent', name: '腾讯' },
      recruitmentType: 'social',
      canonicalEntryUrl: entryUrl,
      officialHosts: [...hosts],
      capabilities: { detail: 'deferred', pagination: 'page', transport: 'json' },
      defaultRateLimit: { requestsPerMinute: 12, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: tencentConfigSchema,
    /** 执行来源适配器的该项操作。 */
    async *discover(context): AsyncIterable<DiscoveryEvent> {
      yield* discoverNumberedPages(context.signal, context.config.pageSize, async (page) => {
        const response = await context.http.request({
          sourceKey: 'tencent.social',
          requestId: context.requestId,
          url: listUrl(context.config, page),
          allowedHosts: hosts,
          signal: context.signal,
          responseType: 'json',
          timeoutMs: context.timeoutMs,
          headers: { referer: entryUrl },
        });
        const parsed = parseSource(
          () => discoverySchema.parse(response.body),
          'Tencent list response no longer matches the verified schema.',
        );
        return {
          total: parsed.Data.Count,
          jobs: parsed.Data.Posts.map(
            (raw) =>
              raw && { externalJobId: raw.PostId, sourceUrl: canonicalDetailUrl(raw.PostId), raw },
          ),
        };
      });
    },
    async fetchDetail(job, context): Promise<TencentDetail> {
      const response = await context.http.request({
        sourceKey: 'tencent.social',
        requestId: context.requestId,
        url: detailUrl(job.externalJobId, context.config.language),
        allowedHosts: hosts,
        signal: context.signal,
        responseType: 'json',
        timeoutMs: context.timeoutMs,
        headers: { referer: job.sourceUrl },
        acceptServerError: isUnavailableDetail,
      });
      if (
        isUnavailableDetail(response.status, response.body) &&
        (await confirmClosure(job, context))
      ) {
        throw new SourceError('not_found', '腾讯招聘已确认该职位下架。', {
          closedJobId: job.externalJobId,
        });
      }
      classifyStatus(response.status, response.headers);
      const parsed = parseSource(
        () => tencentDetailResponseSchema.parse(response.body),
        'Tencent detail response no longer matches the verified schema.',
      );
      if (parsed.Data.PostId !== job.externalJobId) {
        throw new SourceError(
          'parse_changed',
          'Tencent detail returned a different stable job ID.',
        );
      }
      return parsed.Data;
    },
    /** 执行来源适配器的该项操作。 */
    normalize(input, context) {
      return Promise.resolve().then(() => {
        const list = parseSource(
          () => tencentListJobSchema.parse(input.discovered.raw),
          'Tencent discovered job no longer matches the verified schema.',
        );
        const detail = input.detail
          ? parseSource(
              () => tencentDetailSchema.parse(input.detail),
              'Tencent detail response changed.',
            )
          : null;
        if (
          list.PostId !== input.discovered.externalJobId ||
          (detail !== null && detail.PostId !== input.discovered.externalJobId)
        ) {
          throw new SourceError(
            'parse_changed',
            'Tencent list/detail job identity does not match.',
          );
        }
        const description = [
          `岗位职责\n${list.Responsibility}`,
          detail ? `岗位要求\n${detail.Requirement}` : null,
          detail?.DepartmentIntroduction ? `部门介绍\n${detail.DepartmentIntroduction}` : null,
        ]
          .filter((value): value is string => value !== null)
          .join('\n\n');
        const taxonomy = normalizeJobTaxonomy(optionalText(list.CategoryName));
        const recruitmentCategory =
          normalizeRecruitmentCategory(list.RecruitPostName) === 'internship'
            ? 'internship'
            : 'social';
        return {
          job: parseNormalizedJob({
            companyId: context.companyId,
            sourceId: context.sourceId,
            externalJobId: list.PostId,
            title: list.RecruitPostName,
            department: optionalText(list.ComName, list.BGName),
            jobFamily: taxonomy.jobFamily,
            jobSubfamily: taxonomy.jobSubfamily,
            recruitmentCategory,
            locations: list.LocationName ? [list.LocationName] : [],
            employmentType: recruitmentCategory === 'internship' ? '实习' : '全职',
            experienceText: optionalText(list.RequireWorkYearsName),
            educationText: null,
            description,
            detailUrl: canonicalDetailUrl(list.PostId),
            applyUrl: applyUrl(list),
            publishedAt: publishedAt(list.LastUpdateTime),
          }),
          provenance: {
            title: '$.Data.RecruitPostName',
            department: '$.Data.ComName|$.Data.BGName',
            jobFamily: '$.Data.CategoryName',
            locations: '$.Data.LocationName',
            description: '$.Data.Responsibility+$.Data.Requirement',
            publishedAt: '$.Data.LastUpdateTime',
          },
          sourcePrivateJson: {
            bgCode: list.ComCode ?? null,
            productName: list.ProductName ?? null,
            sourceType: list.SourceID,
          },
        };
      });
    },
    async healthCheck(context): Promise<SourceHealth> {
      const startedAt = Date.now();
      try {
        const response = await context.http.request({
          sourceKey: 'tencent.social',
          requestId: context.requestId,
          url: listUrl({ ...context.config, pageSize: 1 }, 1),
          allowedHosts: hosts,
          signal: context.signal,
          responseType: 'json',
          timeoutMs: context.timeoutMs,
          headers: { referer: entryUrl },
        });
        const parsed = tencentListResponseSchema.parse(response.body);
        return {
          status: parsed.Data.Posts.length > 0 ? 'healthy' : 'degraded',
          checkedAt: Date.now(),
          latencyMs: Date.now() - startedAt,
          signals: [
            {
              key: 'anonymous_list_schema',
              ok: parsed.Data.Posts.length > 0,
              diagnostic: parsed.Data.Count > 0 ? null : 'Tencent returned an empty public list.',
            },
          ],
          errorCategory: null,
        };
      } catch (error) {
        const sourceError =
          error instanceof SourceError
            ? error
            : new SourceError(
                'parse_changed',
                error instanceof ZodError
                  ? 'Tencent health response schema changed.'
                  : 'Tencent health check failed.',
                { cause: error },
              );
        return {
          status: sourceError.category === 'temporary' ? 'degraded' : 'unhealthy',
          checkedAt: Date.now(),
          latencyMs: Date.now() - startedAt,
          signals: [
            { key: 'anonymous_list_schema', ok: false, diagnostic: sourceError.safeDiagnostic },
          ],
          errorCategory: sourceError.category,
        };
      }
    },
  };
}
