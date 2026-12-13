import { parseNormalizedJob } from '@jobhunter/recruitment/domain';
import {
  SourceError,
  SourcePageStream,
  validProbe,
  canonicalizeOfficialUrl,
  type DiscoveryEvent,
  type JobSourceAdapter,
  type SourceHealth,
  type SourcePageCollectionRequest,
  type SourcePageClient,
  type SourcePageCollection,
} from '@jobhunter/recruitment/source-contracts';
import { normalizeJobTaxonomy } from '../../../shared/normalization/job-taxonomy.js';
import {
  qihoo360ConfigSchema,
  qihoo360DetailResponseSchema,
  qihoo360JobSchema,
  type Qihoo360Config,
  type Qihoo360Detail,
} from './schemas.js';

const hosts = ['hr.360.cn'] as const;
const entryUrl = 'https://hr.360.cn/hr/list';
const identitySchema = qihoo360JobSchema.pick({ id: true }).loose();

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function browserRequest(context: {
  readonly requestId: string;
  readonly signal: AbortSignal;
  readonly timeoutMs: number;
}): SourcePageCollectionRequest {
  return {
    sourceKey: 'qihoo360.social',
    requestId: context.requestId,
    url: entryUrl,
    allowedHosts: hosts,
    signal: context.signal,
    timeoutMs: context.timeoutMs,
    operationTimeoutMs: 3600000,
    maximumPages: 10,
    maximumResponseBytes: 2 * 1024 * 1024,
    listEndpointPath: '/v2/index/getlistsearch',
    responseShape: 'qihoo360-jobs' as const,
  };
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function collect(
  context: {
    readonly page?: SourcePageClient;
    readonly requestId: string;
    readonly signal: AbortSignal;
    readonly timeoutMs: number;
  },
  probe = false,
): Promise<SourcePageCollection> {
  if (!context.page?.collect)
    throw new SourceError('access_blocked', '360 requires a normal anonymous browser session.');
  return context.page.collect({
    ...browserRequest(context),
    ...(probe ? { maximumPages: 1, probe } : {}),
  });
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
export function createQihoo360SocialAdapter(): JobSourceAdapter<Qihoo360Config, Qihoo360Detail> {
  return {
    metadata: {
      key: 'qihoo360.social',
      version: '1.0.0',
      company: { slug: 'qihoo360', name: '360' },
      recruitmentType: 'social',
      canonicalEntryUrl: entryUrl,
      officialHosts: [...hosts],
      capabilities: { detail: 'deferred', pagination: 'page', transport: 'browser' },
      defaultRateLimit: { requestsPerMinute: 6, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: qihoo360ConfigSchema,
    /** 执行来源适配器的该项操作。 */
    async *discover(context): AsyncIterable<DiscoveryEvent> {
      if (!context.page?.collect)
        throw new SourceError('access_blocked', '360 requires a normal anonymous browser session.');
      const stream = new SourcePageStream(context.page, browserRequest(context));
      let discoveredCount = 0;
      const seen = new Set<string>();

      let unidentified = false;
      let duplicateIds = 0;
      for await (const page of stream) {
        for (const value of page.records) {
          const result = identitySchema.safeParse(value);
          if (!result.success) {
            unidentified = true;

            continue;
          }
          const job = result.data;
          if (seen.has(job.id)) {
            duplicateIds++;
            continue;
          }
          seen.add(job.id);
          discoveredCount += 1;
          yield {
            type: 'job',
            job: {
              externalJobId: job.id,
              sourceUrl: canonicalizeOfficialUrl(`https://hr.360.cn/hr/detail/${job.id}`, hosts),
              raw: job,
            },
          };
        }
        yield { type: 'page', page: page.page, discoveredCount };
      }
      const collection = stream.summary;
      const coverage = unidentified ? 'partial' : collection.coverage;
      yield {
        type: 'complete',
        coverage,
        cursor: null,
        pages: collection.fetchedPages,
        discoveredCount,
        diagnostics: {
          retryable: false,
          ...collection.diagnostics,
          duplicateIds: Math.max(duplicateIds, collection.diagnostics?.duplicateIds ?? 0),
          discoveredCount,
          fetchedPages: collection.fetchedPages,
          reason:
            collection.diagnostics?.reason ??
            (unidentified
              ? 'missing_job_identity'
              : coverage === 'complete'
                ? null
                : 'incomplete_collection'),
          absenceReliable:
            coverage === 'complete' &&
            !duplicateIds &&
            collection.diagnostics?.absenceReliable === true,
        },
      };
    },
    async fetchDetail(job, context) {
      const detailUrl = canonicalizeOfficialUrl(
        `https://hr.360.cn/hr/detail/${job.externalJobId}`,
        hosts,
      );
      const url = new URL('https://hr.360.cn/v2/index/getjobone');
      url.searchParams.set('id', job.externalJobId);
      const response = await context.http.request({
        sourceKey: 'qihoo360.social',
        requestId: context.requestId,
        url: url.toString(),
        allowedHosts: hosts,
        signal: context.signal,
        timeoutMs: context.timeoutMs,
        responseType: 'json',
        headers: {
          referer: detailUrl,
          'x-requested-with': 'XMLHttpRequest',
        },
      });
      const detail = qihoo360DetailResponseSchema.parse(response.body).data;
      if (detail.id !== job.externalJobId) {
        throw new SourceError('parse_changed', '360 detail identity differs from the list job.');
      }
      return detail;
    },
    /** 执行来源适配器的该项操作。 */
    normalize(input, context) {
      const job = qihoo360JobSchema.parse(input.discovered.raw);
      const detail = input.detail;
      const taxonomy = normalizeJobTaxonomy(job.position ?? job.type ?? job.title);
      const url = canonicalizeOfficialUrl(`https://hr.360.cn/hr/detail/${job.id}`, hosts);
      return Promise.resolve({
        job: parseNormalizedJob({
          companyId: context.companyId,
          sourceId: context.sourceId,
          externalJobId: job.id,
          title: job.title,
          department: null,
          jobFamily: taxonomy.jobFamily,
          jobSubfamily: taxonomy.jobSubfamily,
          recruitmentCategory: 'social',
          locations: job.area ? [job.area] : [],
          employmentType: '全职',
          experienceText: detail?.year ?? null,
          educationText: null,
          description:
            detail === null
              ? [job.type, job.position, job.area].filter(Boolean).join(' / ')
              : [detail.description, detail.qualification].filter(Boolean).join('\n\n'),
          detailUrl: url,
          applyUrl: url,
          publishedAt: null,
        }),
        provenance: {
          title: '$.title',
          locations: '$.area',
          description: detail === null ? '$.type+$.position' : '$detail.description+qualification',
        },
        sourcePrivateJson: { publishedDate: job.date ?? null },
      });
    },
    async healthCheck(context): Promise<SourceHealth> {
      const startedAt = Date.now();
      try {
        const collection = await collect(context, true);
        const sample = collection.pages[0]?.records[0];
        const ok = validProbe(collection) && qihoo360JobSchema.safeParse(sample).success;
        return {
          status: ok ? 'healthy' : 'degraded',
          checkedAt: Date.now(),
          latencyMs: Date.now() - startedAt,
          signals: [
            { key: 'anonymous_browser_list', ok, diagnostic: ok ? null : 'Collection incomplete.' },
          ],
          errorCategory: null,
        };
      } catch (error) {
        const sourceError =
          error instanceof SourceError
            ? error
            : new SourceError('temporary', '360 health check failed.', { cause: error });
        return {
          status: 'unhealthy',
          checkedAt: Date.now(),
          latencyMs: Date.now() - startedAt,
          signals: [{ key: 'anonymous_browser_list', ok: false, diagnostic: sourceError.message }],
          errorCategory: sourceError.category,
        };
      }
    },
  };
}
