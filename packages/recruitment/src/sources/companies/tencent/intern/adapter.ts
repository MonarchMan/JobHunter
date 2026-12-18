import { parseNormalizedJob } from '@jobhunter/recruitment/domain';
import { z, ZodError } from 'zod';
import {
  SourceError,
  discoverNumberedPages,
  canonicalizeOfficialUrl,
  type DiscoveryEvent,
  type JobSourceAdapter,
  type SourceHealth,
} from '@jobhunter/recruitment/source-contracts';
import { normalizeJobTaxonomy } from '../../../shared/normalization/job-taxonomy.js';
import {
  tencentCampusConfigSchema,
  tencentCampusDetailResponseSchema,
  tencentCampusDetailSchema,
  tencentCampusListJobSchema,
  tencentCampusListResponseSchema,
  type TencentCampusConfig,
  type TencentCampusDetail,
} from './schemas.js';

/** 列表协议仍需成功，单条正文缺陷留给 normalize 逐条处理。 */
const discoverySchema = tencentCampusListResponseSchema.extend({
  data: tencentCampusListResponseSchema.shape.data.extend({
    positionList: tencentCampusListJobSchema
      .pick({ postId: true })
      .loose()
      .nullable()
      .catch(null)
      .array(),
  }),
});

const hosts = ['join.qq.com'] as const;
const entryUrl = 'https://join.qq.com/post.html';
const listEndpoint = 'https://join.qq.com/api/v1/position/searchPosition';
const detailEndpoint = 'https://join.qq.com/api/v1/jobDetails/getJobDetailsByPostId';
const internshipProjectMappingIds = [2, 104, 20] as const;
const campusProjectMappingIds = [1] as const;

/** 来源适配器使用的数据结构或契约。 */
interface TencentCampusVariant {
  readonly key: 'tencent.intern' | 'tencent.campus';
  readonly projectMappingIds: readonly number[];
  readonly category: 'internship' | 'campus';
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function headers(referer = entryUrl): Readonly<Record<string, string>> {
  return { 'content-type': 'application/json', accept: 'application/json', referer };
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function listBody(
  page: number,
  pageSize: number,
  projectMappingIds: readonly number[],
  directions: readonly string[] = [],
): string {
  return JSON.stringify({
    projectIdList: [],
    projectMappingIdList: projectMappingIds,
    keyword: '',
    bgList: [],
    workCountryType: 1,
    workCityList: [],
    recruitCityList: [],
    positionFidList: directions,
    pageIndex: page,
    pageSize,
  });
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function jobUrl(postId: string): string {
  return canonicalizeOfficialUrl(
    `https://join.qq.com/post_detail.html?postid=${encodeURIComponent(postId)}`,
    hosts,
  );
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function firstNonEmpty(
  primary: string | null | undefined,
  fallback: string | null | undefined,
): string {
  return (
    [primary, fallback].map((value) => value?.trim() ?? '').find((value) => value.length > 0) ?? ''
  );
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function createTencentCampusVariant(
  variant: TencentCampusVariant,
): JobSourceAdapter<TencentCampusConfig, TencentCampusDetail> {
  return {
    metadata: {
      key: variant.key,
      version: '1.0.1',
      company: { slug: 'tencent', name: '腾讯' },
      recruitmentType: 'campus',
      canonicalEntryUrl: entryUrl,
      officialHosts: [...hosts],
      capabilities: { detail: 'deferred', pagination: 'page', transport: 'json' },
      defaultRateLimit: { requestsPerMinute: 12, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: tencentCampusConfigSchema,
    categoryId(raw) {
      const row = tencentCampusListJobSchema.safeParse(raw);
      return row.success ? String(row.data.positionFamily) : null;
    },
    /** 执行来源适配器的该项操作。 */
    async *discover(context): AsyncIterable<DiscoveryEvent> {
      // 官网父类编号不是查询 ID，使用本轮公开字典把每个父类展开为完整的子类并集。
      let directions: string[] = [];
      if (context.categoryIds?.length) {
        const response = await context.http.request({
          sourceKey: variant.key,
          requestId: context.requestId,
          url: 'https://join.qq.com/api/v1/position/getPositionFamily',
          allowedHosts: hosts,
          signal: context.signal,
          method: 'GET',
          headers: headers(),
          responseType: 'json',
          timeoutMs: context.timeoutMs,
        });
        const groups = z
          .object({
            status: z.literal(0),
            data: z.record(
              z.string(),
              z.array(z.object({ id: z.number().int().positive(), fid: z.number().int() })).min(1),
            ),
          })
          .safeParse(response.body);
        if (
          groups.success &&
          context.categoryIds.every((key) =>
            groups.data.data[key]?.every((child) => String(child.fid) === key),
          )
        ) {
          directions = context.categoryIds.flatMap((key) =>
            (groups.data.data[key] ?? []).map((child) => String(child.id)),
          );
        }
      }
      yield* discoverNumberedPages(context.signal, context.config.pageSize, async (page) => {
        const response = await context.http.request({
          sourceKey: variant.key,
          requestId: context.requestId,
          url: listEndpoint,
          allowedHosts: hosts,
          signal: context.signal,
          method: 'POST',
          headers: headers(),
          body: listBody(page, context.config.pageSize, variant.projectMappingIds, directions),
          responseType: 'json',
          timeoutMs: context.timeoutMs,
        });
        const pageResult = discoverySchema.safeParse(response.body);
        if (!pageResult.success)
          throw new SourceError('parse_changed', 'Tencent campus list response changed.', {
            cause: pageResult.error,
          });
        const parsed = pageResult.data;
        return {
          total: parsed.data.count,
          jobs: parsed.data.positionList.map(
            (raw) => raw && { externalJobId: raw.postId, sourceUrl: jobUrl(raw.postId), raw },
          ),
        };
      });
    },
    async fetchDetail(job, context) {
      const url = new URL(detailEndpoint);
      url.searchParams.set('postId', job.externalJobId);
      const response = await context.http.request({
        sourceKey: variant.key,
        requestId: context.requestId,
        url: url.toString(),
        allowedHosts: hosts,
        signal: context.signal,
        headers: headers(job.sourceUrl),
        responseType: 'json',
        timeoutMs: context.timeoutMs,
      });
      let detail: TencentCampusDetail;
      try {
        detail = tencentCampusDetailResponseSchema.parse(response.body).data;
      } catch (error) {
        if (!(error instanceof ZodError)) throw error;
        const diagnostic = error.issues
          .map((issue) => `${issue.path.join('.') || 'response'}: ${issue.message}`)
          .join('; ');
        throw new SourceError('parse_changed', `Tencent detail response changed: ${diagnostic}`, {
          cause: error,
        });
      }
      if (detail.postId !== job.externalJobId)
        throw new SourceError('parse_changed', 'Tencent campus detail returned another job ID.');
      return detail;
    },
    /** 执行来源适配器的该项操作。 */
    normalize(input, context) {
      const list = tencentCampusListJobSchema.parse(input.discovered.raw);
      const detail = input.detail ? tencentCampusDetailSchema.parse(input.detail) : null;
      if (
        list.postId !== input.discovered.externalJobId ||
        (detail && list.postId !== detail.postId)
      )
        throw new SourceError('parse_changed', 'Tencent campus list/detail identity differs.');
      const taxonomy = normalizeJobTaxonomy(detail?.tidName ?? list.positionTitle);
      const locations =
        detail?.workCityList ??
        (list.workCities ?? '')
          .split(/[\s,，/]+/)
          .map((value) => value.trim())
          .filter(Boolean);
      const description = detail
        ? [
            `岗位职责\n${firstNonEmpty(detail.desc, detail.topicDetail)}`,
            `岗位要求\n${firstNonEmpty(detail.request, detail.topicRequirement)}`,
            detail.internBonus ? `实习加分项\n${detail.internBonus}` : null,
          ]
            .filter(Boolean)
            .join('\n\n')
        : [
            `职位名称\n${list.positionTitle}`,
            `招聘项目\n${list.projectName}`,
            `招聘标签\n${list.recruitLabelName}`,
          ].join('\n\n');
      return Promise.resolve({
        job: parseNormalizedJob({
          companyId: context.companyId,
          sourceId: context.sourceId,
          externalJobId: list.postId,
          title: detail?.title ?? list.positionTitle,
          department: null,
          jobFamily: taxonomy.jobFamily,
          jobSubfamily: taxonomy.jobSubfamily,
          recruitmentCategory: variant.category,
          locations,
          employmentType: variant.category === 'internship' ? '实习' : '全职',
          experienceText: null,
          educationText: null,
          description,
          detailUrl: jobUrl(list.postId),
          applyUrl: jobUrl(list.postId),
          publishedAt: null,
        }),
        provenance: {
          title: '$.data.title',
          locations: '$.data.workCityList',
          description: `${detail?.desc?.trim() ? '$.data.desc' : '$.data.topicDetail'}+${detail?.request?.trim() ? '$.data.request' : '$.data.topicRequirement'}`,
        },
        sourcePrivateJson: {
          projectName: detail?.projectName ?? list.projectName,
          recruitLabelName: detail?.recruitLabelName ?? list.recruitLabelName,
        },
      });
    },
    async healthCheck(context): Promise<SourceHealth> {
      const startedAt = Date.now();
      try {
        const response = await context.http.request({
          sourceKey: variant.key,
          requestId: context.requestId,
          url: listEndpoint,
          allowedHosts: hosts,
          signal: context.signal,
          method: 'POST',
          headers: headers(),
          body: listBody(1, 1, variant.projectMappingIds),
          responseType: 'json',
          timeoutMs: context.timeoutMs,
        });
        const parsed = tencentCampusListResponseSchema.parse(response.body);
        const ok = parsed.data.positionList.length > 0;
        return {
          status: ok ? 'healthy' : 'degraded',
          checkedAt: Date.now(),
          latencyMs: Date.now() - startedAt,
          signals: [
            {
              key: `anonymous_${variant.category}_list`,
              ok,
              diagnostic: ok ? null : `Tencent returned no ${variant.category} jobs.`,
            },
          ],
          errorCategory: null,
        };
      } catch (error) {
        const sourceError =
          error instanceof SourceError
            ? error
            : new SourceError('parse_changed', `Tencent ${variant.category} health check failed.`, {
                cause: error,
              });
        return {
          status: 'unhealthy',
          checkedAt: Date.now(),
          latencyMs: Date.now() - startedAt,
          signals: [
            {
              key: `anonymous_${variant.category}_list`,
              ok: false,
              diagnostic: sourceError.safeDiagnostic,
            },
          ],
          errorCategory: sourceError.category,
        };
      }
    },
  };
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
export function createTencentInternAdapter(): JobSourceAdapter<
  TencentCampusConfig,
  TencentCampusDetail
> {
  return createTencentCampusVariant({
    key: 'tencent.intern',
    projectMappingIds: internshipProjectMappingIds,
    category: 'internship',
  });
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
export function createTencentCampusAdapter(): JobSourceAdapter<
  TencentCampusConfig,
  TencentCampusDetail
> {
  return createTencentCampusVariant({
    key: 'tencent.campus',
    projectMappingIds: campusProjectMappingIds,
    category: 'campus',
  });
}
