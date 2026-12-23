import { parseNormalizedJob } from '@jobhunter/recruitment/domain';
import { utcInstant } from '@jobhunter/common/domain';
import { normalizeJobTaxonomy } from '../../shared/normalization/job-taxonomy.js';
import { normalizeRecruitmentCategory } from '../../shared/normalization/recruitment-category.js';
import {
  SourceError,
  SourcePageStream,
  validProbe,
  discoverNumberedPages,
  canonicalizeOfficialUrl,
  type DiscoveryEvent,
  type JobSourceAdapter,
  type SourceHealth,
} from '@jobhunter/recruitment/source-contracts';
import { ZodError } from 'zod';
import {
  meituanConfigSchema,
  meituanDetailResponseSchema,
  meituanJobSchema,
  meituanListResponseSchema,
  type MeituanConfig,
  type MeituanDetail,
} from './schemas.js';

const hosts = ['zhaopin.meituan.com'] as const;
const entryUrl = 'https://zhaopin.meituan.com/web/social';
const listEndpoint = 'https://zhaopin.meituan.com/api/official/job/getJobList';
const detailEndpoint = 'https://zhaopin.meituan.com/api/official/job/getJobDetail';

/** 两种传输均以官方发布 ID 为准，缺失身份的行保留分页占位。 */
const identitySchema = meituanJobSchema.pick({ jobUnionId: true }).loose().nullable().catch(null);
const discoverySchema = meituanListResponseSchema.extend({
  data: meituanListResponseSchema.shape.data.extend({ list: identitySchema.array() }),
});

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
function requestHeaders(referer: string): Readonly<Record<string, string>> {
  return {
    'content-type': 'application/json',
    origin: 'https://zhaopin.meituan.com',
    referer,
  };
}

/** 官网 JF 字典的父类编码。保留全部子类以覆盖跨方向职位。 */
const familyCodes = new Map([
  ['技术类', '11001'],
  ['产品类', '11002'],
  ['运营类', '11003'],
  ['设计类', '11004'],
  ['市场营销类', '11005'],
  ['职能类', '11006'],
  ['金融类', '11007'],
  ['商业分析类', '11008'],
  ['零售类', '11009'],
  ['销售、客服与支持类', '11010'],
  ['综合类', '11011'],
]);

/** 保留原招聘类型，官网职类只作并集预筛。 */
function listBody(
  config: MeituanConfig,
  page: number,
  jobTypeCodes: readonly string[],
  ids?: readonly string[],
): string {
  return JSON.stringify({
    page: { pageNo: page, pageSize: config.pageSize },
    jobShareType: config.jobShareType,
    keywords: config.keywords,
    cityList: [],
    department: [],
    jfJgList: ids?.map((code) => ({ code, subCode: [] })) ?? [],
    jobType: jobTypeCodes.map((code) => ({ code, subCode: [] })),
    typeCode: [],
    specialCode: [],
    u_query_id: null,
    r_query_id: null,
  });
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function detailBody(externalJobId: string, config: MeituanConfig): string {
  return JSON.stringify({ jobUnionId: externalJobId, jobShareType: config.jobShareType });
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function canonicalJobUrl(
  pathname: '/web/position/detail' | '/web/delivery-confirm',
  id: string,
): string {
  const url = new URL(`https://zhaopin.meituan.com${pathname}`);
  url.searchParams.set('jobUnionId', id);
  url.searchParams.set('jobShareType', '1');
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
function publishedAt(detail: MeituanDetail): ReturnType<typeof utcInstant> | null {
  const value = detail.firstPostTime ?? detail.refreshTime;
  return value === null || value === undefined ? null : utcInstant(value);
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function descriptions(detail: MeituanDetail): string {
  return [
    detail.desc ? `岗位简介\n${detail.desc}` : null,
    detail.departmentIntro ? `部门介绍\n${detail.departmentIntro}` : null,
    detail.jobDuty ? `岗位职责\n${detail.jobDuty}` : null,
    detail.jobRequirement ? `任职要求\n${detail.jobRequirement}` : null,
    detail.precedence ? `优先条件\n${detail.precedence}` : null,
    detail.highLight ? `岗位亮点\n${detail.highLight}` : null,
  ]
    .filter((value): value is string => value !== null)
    .join('\n\n');
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function createMeituanChannelAdapter(options: {
  readonly key: 'meituan.social' | 'meituan.intern' | 'meituan.campus';
  readonly entryUrl: string;
  readonly jobTypeCodes: readonly string[];
  readonly category: 'social' | 'internship' | 'campus';
}): JobSourceAdapter<MeituanConfig, MeituanDetail> {
  return {
    metadata: {
      key: options.key,
      version: '1.0.0',
      company: { slug: 'meituan', name: '美团' },
      recruitmentType: options.category === 'social' ? 'social' : 'campus',
      canonicalEntryUrl: options.entryUrl,
      officialHosts: [...hosts],
      capabilities: {
        detail: options.category === 'internship' ? 'inline' : 'deferred',
        pagination: 'page',
        transport: options.category === 'internship' ? 'browser' : 'json',
      },
      defaultRateLimit: { requestsPerMinute: 12, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: meituanConfigSchema,
    categoryId(raw) {
      const name = identitySchema.parse(raw)?.jobFamily;
      return typeof name === 'string' ? (familyCodes.get(name) ?? null) : null;
    },
    /** 执行来源适配器的该项操作。 */
    async *discover(context): AsyncIterable<DiscoveryEvent> {
      let unidentified = false;
      if (options.category === 'internship') {
        if (!context.page?.collect) {
          throw new SourceError(
            'access_blocked',
            'Meituan internship source requires an anonymous browser collection session.',
          );
        }
        const stream = new SourcePageStream(context.page, {
          ...(context.categoryIds ? { categoryIds: context.categoryIds } : {}),
          sourceKey: options.key,
          requestId: context.requestId,
          url: options.entryUrl,
          allowedHosts: hosts,
          listEndpointPath: '/api/official/job/getJobList',
          responseShape: 'meituan-jobs',
          pageSize: context.config.pageSize,
          maximumPages: 1_000,
          signal: context.signal,
          timeoutMs: context.timeoutMs,
          operationTimeoutMs: 3600000,
          maximumResponseBytes: 2 * 1024 * 1024,
        });
        let discoveredCount = 0;
        const seen = new Set<string>();
        let duplicates = 0;
        for await (const collectedPage of stream) {
          for (const value of collectedPage.records) {
            const raw = identitySchema.parse(value);
            if (!raw) {
              unidentified = true;
              continue;
            }
            if (seen.has(raw.jobUnionId)) {
              duplicates += 1;
              continue;
            }
            seen.add(raw.jobUnionId);
            discoveredCount += 1;
            yield {
              type: 'job',
              job: {
                externalJobId: raw.jobUnionId,
                sourceUrl: canonicalJobUrl('/web/position/detail', raw.jobUnionId),
                raw,
              },
            };
          }
          yield { type: 'page', page: collectedPage.page, discoveredCount };
        }
        const collection = stream.summary;
        yield {
          type: 'complete',
          coverage: unidentified ? 'partial' : collection.coverage,
          cursor: null,
          pages: collection.fetchedPages,
          discoveredCount,
          diagnostics: {
            ...collection.diagnostics,
            reason:
              collection.diagnostics?.reason ?? (unidentified ? 'missing_job_identity' : null),
            retryable: collection.diagnostics?.retryable ?? false,
            absenceReliable:
              !unidentified && duplicates === 0 && collection.diagnostics?.absenceReliable === true,
            discoveredCount,
            duplicateIds: collection.diagnostics?.duplicateIds ?? duplicates,
          },
        };
        return;
      }
      yield* discoverNumberedPages(context.signal, context.config.pageSize, async (page) => {
        const response = await context.http.request({
          sourceKey: options.key,
          requestId: context.requestId,
          url: listEndpoint,
          allowedHosts: hosts,
          signal: context.signal,
          method: 'POST',
          headers: requestHeaders(options.entryUrl),
          body: listBody(context.config, page, options.jobTypeCodes, context.categoryIds),
          responseType: 'json',
          timeoutMs: context.timeoutMs,
        });
        const parsed = parseSource(
          () => discoverySchema.parse(response.body),
          'Meituan list response no longer matches the verified schema.',
        );
        const pageInfo = parsed.data.page;
        return {
          total: pageInfo.totalCount,
          validBoundary: pageInfo.pageNo === page && pageInfo.pageSize === context.config.pageSize,
          jobs: parsed.data.list.map(
            (raw) =>
              raw && {
                externalJobId: raw.jobUnionId,
                sourceUrl: canonicalJobUrl('/web/position/detail', raw.jobUnionId),
                raw,
              },
          ),
        };
      });
    },
    ...(options.category !== 'internship'
      ? {
          async fetchDetail(job, context): Promise<MeituanDetail> {
            const response = await context.http.request({
              sourceKey: options.key,
              requestId: context.requestId,
              url: detailEndpoint,
              allowedHosts: hosts,
              signal: context.signal,
              method: 'POST',
              headers: requestHeaders(job.sourceUrl),
              body: detailBody(job.externalJobId, context.config),
              responseType: 'json',
              timeoutMs: context.timeoutMs,
            });
            const parsed = parseSource(
              () => meituanDetailResponseSchema.parse(response.body),
              'Meituan detail response no longer matches the verified schema.',
            );
            if (parsed.data.jobUnionId !== job.externalJobId) {
              throw new SourceError(
                'parse_changed',
                'Meituan detail returned a different stable job ID.',
              );
            }
            return parsed.data;
          },
        }
      : {}),
    /** 执行来源适配器的该项操作。 */
    normalize(input, context) {
      return Promise.resolve().then(() => {
        const list = parseSource(
          () => meituanJobSchema.parse(input.discovered.raw),
          'Meituan discovered job no longer matches the verified schema.',
        );
        const detail = parseSource(
          () =>
            meituanJobSchema.parse(
              options.category === 'internship' || input.detail === null
                ? input.discovered.raw
                : input.detail,
            ),
          input.detail === null
            ? 'Meituan list record changed.'
            : 'Meituan detail response changed.',
        );
        if (
          list.jobUnionId !== detail.jobUnionId ||
          detail.jobUnionId !== input.discovered.externalJobId
        ) {
          throw new SourceError(
            'parse_changed',
            'Meituan list/detail job identity does not match.',
          );
        }
        const description = descriptions(detail) || `职位名称\n${detail.name}`;
        const taxonomy = normalizeJobTaxonomy(
          optionalText(detail.jobFamily, detail.jobFamilyGroup),
        );
        return {
          job: parseNormalizedJob({
            companyId: context.companyId,
            sourceId: context.sourceId,
            externalJobId: detail.jobUnionId,
            title: detail.name,
            department: optionalText(detail.department[0]?.name),
            jobFamily: taxonomy.jobFamily,
            jobSubfamily: taxonomy.jobSubfamily,
            recruitmentCategory:
              options.category === 'internship'
                ? 'internship'
                : options.category === 'campus'
                  ? 'campus'
                  : normalizeRecruitmentCategory(detail.name) === 'internship'
                    ? 'internship'
                    : 'social',
            locations: detail.cityList.map((city) => city.name),
            employmentType: options.category === 'internship' ? '实习' : '全职',
            experienceText: optionalText(detail.workYear),
            educationText: null,
            description,
            detailUrl: canonicalJobUrl('/web/position/detail', detail.jobUnionId),
            applyUrl: canonicalJobUrl('/web/delivery-confirm', detail.jobUnionId),
            publishedAt: publishedAt(detail),
          }),
          provenance: {
            title: '$.data.name',
            department: '$.data.department[0].name',
            jobFamily: '$.data.jobFamily|$.data.jobFamilyGroup',
            locations: '$.data.cityList[].name',
            description:
              '$.data.desc+$.data.departmentIntro+$.data.jobDuty+$.data.jobRequirement+$.data.precedence+$.data.highLight',
            publishedAt: '$.data.firstPostTime|$.data.refreshTime',
          },
          sourcePrivateJson: {
            jobStatus: detail.jobStatus,
            jobSource: detail.jobSource ?? null,
            jobSpecialCode: detail.jobSpecialCode ?? null,
            expiredTime: detail.expiredTime ?? null,
          },
        };
      });
    },
    async healthCheck(context): Promise<SourceHealth> {
      const startedAt = Date.now();
      try {
        if (options.category === 'internship') {
          if (!context.page?.collect) {
            throw new SourceError(
              'access_blocked',
              'Meituan internship source requires an anonymous browser collection session.',
            );
          }
          const collection = await context.page.collect({
            sourceKey: options.key,
            requestId: context.requestId,
            url: options.entryUrl,
            allowedHosts: hosts,
            listEndpointPath: '/api/official/job/getJobList',
            responseShape: 'meituan-jobs',
            pageSize: context.config.pageSize,
            maximumPages: 1,
            signal: context.signal,
            timeoutMs: context.timeoutMs,
            maximumResponseBytes: 2 * 1024 * 1024,
          });
          const ok =
            validProbe(collection) &&
            meituanJobSchema.safeParse(collection.pages[0]?.records[0]).success;
          return {
            status: ok ? 'healthy' : 'degraded',
            checkedAt: Date.now(),
            latencyMs: Date.now() - startedAt,
            signals: [
              {
                key: 'browser_json_intern_list',
                ok,
                diagnostic: ok ? null : 'Meituan returned no usable internship jobs.',
              },
            ],
            errorCategory: null,
          };
        }
        const response = await context.http.request({
          sourceKey: options.key,
          requestId: context.requestId,
          url: listEndpoint,
          allowedHosts: hosts,
          signal: context.signal,
          method: 'POST',
          headers: requestHeaders(options.entryUrl),
          body: listBody({ ...context.config, pageSize: 1 }, 1, options.jobTypeCodes),
          responseType: 'json',
          timeoutMs: context.timeoutMs,
        });
        const parsed = meituanListResponseSchema.parse(response.body);
        const hasJobs = parsed.data.list.length > 0;
        return {
          status: hasJobs ? 'healthy' : 'degraded',
          checkedAt: Date.now(),
          latencyMs: Date.now() - startedAt,
          signals: [
            {
              key: 'anonymous_list_schema',
              ok: hasJobs,
              diagnostic: hasJobs ? null : 'Meituan returned an empty public list.',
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
                  ? 'Meituan health response schema changed.'
                  : 'Meituan health check failed.',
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

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
export function createMeituanAdapter(): JobSourceAdapter<MeituanConfig, MeituanDetail> {
  return createMeituanChannelAdapter({
    key: 'meituan.social',
    entryUrl,
    jobTypeCodes: ['3'],
    category: 'social',
  });
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
export function createMeituanInternAdapter(): JobSourceAdapter<MeituanConfig, MeituanDetail> {
  return createMeituanChannelAdapter({
    key: 'meituan.intern',
    entryUrl: 'https://zhaopin.meituan.com/web/campus',
    jobTypeCodes: ['2'],
    category: 'internship',
  });
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
export function createMeituanCampusAdapter(): JobSourceAdapter<MeituanConfig, MeituanDetail> {
  return createMeituanChannelAdapter({
    key: 'meituan.campus',
    entryUrl: 'https://zhaopin.meituan.com/web/campus',
    jobTypeCodes: ['1'],
    category: 'campus',
  });
}
