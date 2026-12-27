import { parseNormalizedJob } from '@jobhunter/recruitment/domain';
import { utcInstant } from '@jobhunter/common/domain';
import {
  SourceError,
  SourcePageStream,
  validProbe,
  PageBoundary,
  canonicalizeOfficialUrl,
  type DiscoveryEvent,
  type DiscoveredJob,
  type JobSourceAdapter,
  type SourceHealth,
  type SourceHttpRequest,
  type SourceMetadata,
  type SourcePageCollectionRequest,
  type SourcePageCollectionResponseShape,
} from '@jobhunter/recruitment/source-contracts';
import { ZodError, type z } from 'zod';
import { normalizeJobTaxonomy } from '../normalization/job-taxonomy.js';

/** 沿用浏览器行内正文协议的版本和默认限频。独立站点只补充自己的入口和翻页方式。 */
export const inlineBrowserDefaults = {
  version: '1.0.0',
  defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
  externalIdFingerprintVersion: null,
} as const;

/** 来源适配器使用的数据结构或契约。 */
export interface InlineJobFields {
  readonly externalJobId: string;
  readonly title: string;
  readonly description: string;
  /** 按本站原始职责与要求确认的占位，额外生成的招聘主体或栏目名不算正文。 */
  readonly missingOfficialBody?: true;
  readonly detailUrl: string;
  readonly applyUrl?: string;
  readonly department?: string | null;
  readonly taxonomyText?: string | null;
  readonly recruitmentCategory?: 'internship' | 'campus' | 'social' | null;
  readonly locations?: readonly string[];
  readonly employmentType?: string | null;
  readonly experienceText?: string | null;
  readonly educationText?: string | null;
  readonly publishedAtMs?: number | null;
  readonly provenance?: Readonly<Record<string, string>>;
  readonly sourcePrivateJson?: Readonly<Record<string, unknown>>;
}

/** 来源适配器使用的数据结构或契约。 */
export interface ParsedInlinePage<TRecord> {
  readonly records: readonly TRecord[];
  readonly total: number | null;
  /** 官网有明确下一页导航时优先使用该证据。 */
  readonly hasNext?: boolean;
}

/** 来源适配器使用的数据结构或契约。 */
export interface InlinePagedJsonDefinition<TConfig, TRecord> {
  readonly metadata: SourceMetadata;
  readonly categoryId?: (raw: unknown) => string | null;
  readonly singleCategoryOnly?: true;
  readonly configSchema: z.ZodType<TConfig>;
  readonly pageSize: (config: TConfig) => number;
  readonly request: (context: {
    readonly categoryIds?: readonly string[];
    readonly config: TConfig;
    readonly page: number;
    readonly requestId: string;
    readonly signal: AbortSignal;
    readonly timeoutMs: number;
  }) => SourceHttpRequest;
  readonly parsePage: (body: unknown, page: number) => ParsedInlinePage<unknown>;
  /** 正文异常时仅从原始行核对身份与官方地址，无法归属的行限制覆盖。 */
  readonly identifyRecord?: (value: unknown) =>
    | (Pick<DiscoveredJob, 'externalJobId' | 'sourceUrl'> & {
        readonly category?: 'internship' | 'campus' | 'social';
      })
    | null;
  readonly parseRecord: (value: unknown) => TRecord;
  readonly fields: (record: TRecord) => InlineJobFields;
  /** 具有独立官方分类和严格业务状态校验的入口可以正常返回零职位。 */
  readonly allowEmptyList?: boolean;
  /** 过滤无法使用的已校验记录，但保留其分页计数并禁用本轮下架推断。 */
  readonly skipRecord?: (record: TRecord) => boolean;
  readonly browser?: {
    readonly listEndpointPath: string;
    readonly responseShape: SourcePageCollectionResponseShape;
    /** 开启后，翻页与重读首页都要保持本来源默认请求间隔。 */
    readonly useDefaultPageInterval?: boolean;
    /** 需要逐条展开正文的浏览器门户使用独立的整批预算。 */
    readonly operationTimeoutMs?: number;
  };
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function fallbackCategory(
  type: SourceMetadata['recruitmentType'],
): 'internship' | 'campus' | 'social' | null {
  return type === 'mixed' ? null : type;
}

/** 创建具备 JSON/浏览器分页双路径的 inline 来源适配器。 */
export function createInlinePagedJsonAdapter<TConfig, TRecord>(
  // 1、准备官方请求构造器；2、优先使用浏览器采集；3、否则走受限 JSON 分页；4、统一规范化职位。
  definition: InlinePagedJsonDefinition<TConfig, TRecord>,
): JobSourceAdapter<TConfig, never> {
  const officialHosts = definition.metadata.officialHosts;
  /** 职位的行内数据已包括完整官方字段。缺正文时仍发布身份，交给同步用例记录观察。 */
  const discoveredJob = (fields: InlineJobFields, raw: TRecord): DiscoveredJob => {
    const category =
      fields.recruitmentCategory ?? fallbackCategory(definition.metadata.recruitmentType);
    return {
      externalJobId: fields.externalJobId,
      sourceUrl: canonicalizeOfficialUrl(fields.detailUrl, officialHosts),
      raw,
      ...(fields.missingOfficialBody && category
        ? { skip: { reason: 'missing_official_body', recruitmentCategory: category } as const }
        : {}),
    };
  };
  /** 已确认身份的内容错误由同步服务在 normalize 时隔离，不能丢掉同页其他职位。 */
  const readJob = (
    value: unknown,
    browser: boolean,
  ): Extract<DiscoveryEvent, { type: 'job' }> | null | { skippedId: string } => {
    try {
      const record = definition.parseRecord(value);
      const fields = definition.fields(record);
      if (!browser && definition.skipRecord?.(record)) return { skippedId: fields.externalJobId };
      return {
        type: 'job',
        job: discoveredJob(fields, record),
        category:
          fields.recruitmentCategory ?? fallbackCategory(definition.metadata.recruitmentType),
      };
    } catch (error) {
      if (
        !definition.identifyRecord ||
        !(
          error instanceof ZodError ||
          (error instanceof SourceError && error.category === 'parse_changed')
        )
      )
        throw error;
      const identity = definition.identifyRecord(value);
      if (!identity) return null;
      return {
        type: 'job',
        category: identity.category ?? fallbackCategory(definition.metadata.recruitmentType),
        job: {
          externalJobId: identity.externalJobId,
          sourceUrl: canonicalizeOfficialUrl(identity.sourceUrl, officialHosts),
          raw: value,
        },
      };
    }
  };
  const browserRequest = (context: {
    readonly categoryIds?: readonly string[];
    readonly requestId: string;
    readonly signal: AbortSignal;
    readonly timeoutMs: number;
    readonly config: TConfig;
  }): SourcePageCollectionRequest => ({
    sourceKey: definition.metadata.key,
    ...(context.categoryIds ? { categoryIds: context.categoryIds } : {}),
    requestId: context.requestId,
    url: definition.metadata.canonicalEntryUrl,
    allowedHosts: officialHosts,
    signal: context.signal,
    timeoutMs: context.timeoutMs,
    operationTimeoutMs: definition.browser?.operationTimeoutMs ?? 3600000,
    maximumPages: 1_000,
    maximumResponseBytes: 2 * 1024 * 1024,
    pageSize: definition.pageSize(context.config),
    ...(definition.browser?.useDefaultPageInterval
      ? {
          minimumRequestIntervalMs: Math.ceil(
            60_000 / definition.metadata.defaultRateLimit.requestsPerMinute,
          ),
        }
      : {}),
    listEndpointPath: definition.browser?.listEndpointPath ?? '',
    responseShape: definition.browser?.responseShape ?? ('ats-job-posts' as const),
  });
  const requestPage = async (
    context: Parameters<JobSourceAdapter<TConfig, never>['discover']>[0],
    page: number,
  ): Promise<ParsedInlinePage<unknown>> => {
    const response = await context.http.request(
      definition.request({
        config: context.config,
        ...(context.categoryIds ? { categoryIds: context.categoryIds } : {}),
        page,
        requestId: context.requestId,
        signal: context.signal,
        timeoutMs: context.timeoutMs,
      }),
    );
    try {
      return definition.parsePage(response.body, page);
    } catch (error) {
      if (error instanceof SourceError) throw error;
      throw new SourceError(
        'parse_changed',
        `${definition.metadata.company.name} list response no longer matches its schema.`,
        { cause: error },
      );
    }
  };

  return {
    metadata: definition.metadata,
    configSchema: definition.configSchema,
    ...(definition.categoryId ? { categoryId: definition.categoryId } : {}),
    ...(definition.singleCategoryOnly ? { singleCategoryOnly: true } : {}),
    /** 执行来源适配器的该项操作。 */
    async *discover(context): AsyncIterable<DiscoveryEvent> {
      if (definition.browser && context.page?.collect) {
        const stream = new SourcePageStream(context.page, browserRequest(context));
        const seen = new Set<string>();
        let discoveredCount = 0;
        let duplicates = 0;
        let unidentified = false;
        for await (const page of stream) {
          for (const value of page.records) {
            const event = readJob(value, true);
            if (!event || 'skippedId' in event) {
              unidentified = true;
              continue;
            }
            const { job } = event;
            if (seen.has(job.externalJobId)) {
              duplicates++;
              continue;
            }
            seen.add(job.externalJobId);
            discoveredCount += 1;
            yield event;
          }
          yield { type: 'page', page: page.page, discoveredCount };
        }
        const collection = stream.summary;
        yield {
          type: 'complete',
          coverage: unidentified ? 'partial' : collection.coverage,
          cursor: null,
          pages: collection.fetchedPages,
          discoveredCount,
          ...(duplicates || unidentified
            ? {
                diagnostics: {
                  retryable: false,
                  ...collection.diagnostics,
                  duplicateIds: Math.max(duplicates, collection.diagnostics?.duplicateIds ?? 0),
                  discoveredCount,
                  fetchedPages: collection.fetchedPages,
                  reason:
                    collection.diagnostics?.reason ??
                    (unidentified ? 'missing_job_identity' : null),
                  absenceReliable: false,
                },
              }
            : collection.diagnostics
              ? { diagnostics: collection.diagnostics }
              : {}),
        };
        return;
      }
      const pageSize = definition.pageSize(context.config);
      const seen = new Set<string>();
      let expectedTotal: number | null = null;
      let expectedPages: number | null = null;
      let totalChanged = false;
      let reason: string | null = null;
      let duplicateIds = 0;
      let returnedCount = 0;
      let skippedRecords = 0;
      let discoveredCount = 0;
      let fetchedPages = 0;
      const boundary = new PageBoundary();

      for (let page = 1; page <= 1_000; page += 1) {
        if (context.signal.aborted)
          throw new SourceError('temporary', 'Source discovery was aborted.');
        const parsed = await requestPage(context, page);
        returnedCount += parsed.records.length;
        fetchedPages = page;
        if (page === 1) {
          expectedTotal = parsed.total;
          expectedPages =
            expectedTotal === null ? null : Math.max(1, Math.ceil(expectedTotal / pageSize));
        } else if (parsed.total !== expectedTotal) {
          totalChanged = true;
        }
        if (parsed.records.length > pageSize) {
          throw new SourceError(
            'parse_changed',
            'Source returned more jobs than the requested page size.',
          );
        }
        const rawIds: (string | null)[] = [];
        for (const value of parsed.records) {
          const event = readJob(value, false);
          if (!event) {
            rawIds.push(null);
            reason = 'missing_job_identity';
            continue;
          }
          if ('skippedId' in event) {
            rawIds.push(event.skippedId);
            skippedRecords += 1;
            continue;
          }
          const { job } = event;
          rawIds.push(job.externalJobId);
          if (seen.has(job.externalJobId)) {
            duplicateIds += 1;
            continue;
          }
          seen.add(job.externalJobId);
          discoveredCount += 1;
          yield event;
        }
        yield { type: 'page', page, discoveredCount };
        // 短页确认列表边界；连续两个相同的满页表明列表没有推进。
        const step = boundary.advance(rawIds, pageSize, parsed.hasNext);
        if (step === 'terminal') break;
        if (step !== 'next') {
          reason = step;
          break;
        }
        if (page === 1_000) reason = 'maximum_pages_reached';
      }

      yield {
        type: 'complete',
        coverage: reason === null ? 'complete' : 'partial',
        cursor: null,
        pages: fetchedPages,
        discoveredCount,
        diagnostics: {
          reason,
          retryable: false,
          absenceReliable:
            reason === null &&
            duplicateIds === 0 &&
            skippedRecords === 0 &&
            !totalChanged &&
            (expectedTotal === null || returnedCount === expectedTotal),
          expectedCount: expectedTotal,
          discoveredCount,
          expectedPages,
          fetchedPages,
          duplicateIds,
          totalChanged,
        },
      };
    },
    /** 执行来源适配器的该项操作。 */
    normalize(input, context) {
      const record = definition.parseRecord(input.discovered.raw);
      const fields = definition.fields(record);
      if (fields.externalJobId !== input.discovered.externalJobId)
        throw new SourceError('parse_changed', 'Discovered and normalized job identity differs.');
      const taxonomy = normalizeJobTaxonomy(fields.taxonomyText ?? fields.title);
      const category =
        fields.recruitmentCategory ?? fallbackCategory(definition.metadata.recruitmentType);
      const detailUrl = canonicalizeOfficialUrl(fields.detailUrl, officialHosts);
      const applyUrl = canonicalizeOfficialUrl(fields.applyUrl ?? fields.detailUrl, officialHosts);
      return Promise.resolve({
        job: parseNormalizedJob({
          companyId: context.companyId,
          sourceId: context.sourceId,
          externalJobId: fields.externalJobId,
          title: fields.title,
          department: fields.department ?? null,
          jobFamily: taxonomy.jobFamily,
          jobSubfamily: taxonomy.jobSubfamily,
          recruitmentCategory: category,
          locations: [...(fields.locations ?? [])],
          employmentType: fields.employmentType ?? null,
          experienceText: fields.experienceText ?? null,
          educationText: fields.educationText ?? null,
          description: fields.description,
          detailUrl,
          applyUrl,
          publishedAt:
            fields.publishedAtMs === null || fields.publishedAtMs === undefined
              ? null
              : utcInstant(fields.publishedAtMs),
        }),
        provenance: fields.provenance ?? {},
        sourcePrivateJson: fields.sourcePrivateJson ?? {},
        ...(fields.missingOfficialBody ? { missingOfficialBody: true as const } : {}),
      });
    },
    async healthCheck(context): Promise<SourceHealth> {
      const startedAt = Date.now();
      try {
        if (definition.browser && context.page?.collect) {
          const collection = await context.page.collect({
            ...browserRequest(context),
            maximumPages: 1,
            probe: true,
            operationTimeoutMs: context.timeoutMs,
          });
          const sample = collection.pages[0]?.records[0];
          if (sample !== undefined) definition.parseRecord(sample);
          const ok =
            validProbe(collection) &&
            (sample !== undefined ||
              (definition.allowEmptyList === true && collection.coverage === 'complete'));
          return {
            status: ok ? 'healthy' : 'degraded',
            checkedAt: Date.now(),
            latencyMs: Date.now() - startedAt,
            signals: [
              {
                key: 'anonymous_browser_list',
                ok,
                diagnostic: ok ? null : 'Browser collection returned no usable jobs.',
              },
            ],
            errorCategory: null,
          };
        }
        const page = await requestPage({ ...context, cursor: null }, 1);
        if (page.records.length) definition.parseRecord(page.records[0]);
        const ok = page.records.length > 0 || definition.allowEmptyList === true;
        return {
          status: ok ? 'healthy' : 'degraded',
          checkedAt: Date.now(),
          latencyMs: Date.now() - startedAt,
          signals: [{ key: 'anonymous_job_list', ok, diagnostic: ok ? null : 'No jobs returned.' }],
          errorCategory: null,
        };
      } catch (error) {
        const sourceError =
          error instanceof SourceError
            ? error
            : new SourceError(
                error instanceof ZodError ? 'parse_changed' : 'temporary',
                'Source health check failed.',
                { cause: error },
              );
        return {
          status: 'unhealthy',
          checkedAt: Date.now(),
          latencyMs: Date.now() - startedAt,
          signals: [{ key: 'anonymous_job_list', ok: false, diagnostic: sourceError.message }],
          errorCategory: sourceError.category,
        };
      }
    },
  };
}
