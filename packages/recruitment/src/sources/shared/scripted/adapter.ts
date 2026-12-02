import { parseNormalizedJob } from '@jobhunter/recruitment/domain';
import { utcInstant } from '@jobhunter/common/domain';
import { normalizeJobTaxonomy } from '../normalization/job-taxonomy.js';
import { normalizeRecruitmentCategory } from '../normalization/recruitment-category.js';
import {
  SourceError,
  canonicalizeOfficialUrl,
  type DiscoveryEvent,
  type DiscoveredJob,
  type JobSourceAdapter,
  type SourceHealth,
  type SourceHttpRequest,
  type SourcePageCollection,
  type SourcePageCollectionResponseShape,
} from '@jobhunter/recruitment/source-contracts';
import { ZodError } from 'zod';
import { scriptedConfigSchema, type ScriptedConfig } from './schemas.js';

/** 来源适配器使用的类型约束。 */
type RecordValue = Record<string, unknown>;

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
export interface ScriptedAdapterDefinition {
  readonly key: string;
  readonly company: { readonly slug: string; readonly name: string };
  readonly recruitmentType: 'campus' | 'social' | 'mixed';
  readonly fixedRecruitmentCategory?: 'internship' | 'campus' | 'social';
  readonly entryUrl: string;
  readonly hosts: readonly string[];
  readonly transport?: 'json' | 'browser';
  readonly browser?: {
    readonly listEndpointPath: string;
    readonly responseShape: SourcePageCollectionResponseShape;
    /** 官网页面后续分页请求沿用来源限流间隔。 */
    readonly minimumRequestIntervalMs?: number;
    /** 由正常浏览器会话重放时使用的列表容量与整轮预算。 */
    readonly pageSize?: number;
    readonly operationTimeoutMs?: number;
    /** 解析后的记录可声明只观察身份，不进入正文处理。 */
    readonly skipRecord?: (record: RecordValue) => DiscoveredJob['skip'];
  };
  readonly requiresRuntimeToken?: 'signature' | 'xiaohongshu';
  readonly recordSchema: { parse(value: unknown): RecordValue };
  /** 官网总数只用于诊断；校验实际分页，读至空页后按职位 ID 去重。 */
  readonly readCountedHttpPage?: (body: unknown) => {
    readonly items: RecordValue[];
    readonly total: number;
    readonly page: number;
    readonly pageSize: number;
  };
  readonly jobUrl?: (record: RecordValue, externalJobId: string) => string;
  readonly request: (context: {
    readonly config: ScriptedConfig;
    readonly page: number;
    readonly requestId: string;
    readonly signal: AbortSignal;
    readonly timeoutMs: number;
  }) => SourceHttpRequest;
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function text(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function firstText(record: RecordValue, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = text(record[key]);
    if (value) return value;
  }
  return null;
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function recruitmentCategoryFor(
  record: RecordValue,
  fallback: ScriptedAdapterDefinition['recruitmentType'],
): 'internship' | 'campus' | 'social' | null {
  const explicit = firstText(record, [
    'employmentType',
    'recruitTypeName',
    'recruitmentType',
    'projectType',
    'projectName',
  ]);
  const explicitCategory = normalizeRecruitmentCategory(explicit);
  if (explicitCategory) return explicitCategory;
  const titleCategory = normalizeRecruitmentCategory(
    firstText(record, ['title', 'name', 'positionName', 'positionNameOpen', 'jobName']),
  );
  return titleCategory ?? normalizeRecruitmentCategory(fallback);
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function findArray(value: unknown, depth = 0): RecordValue[] | null {
  if (depth > 4) return null;
  if (Array.isArray(value) && value.every(isRecord)) return value;
  if (!isRecord(value)) return null;
  for (const key of [
    'list',
    'items',
    'records',
    'posts',
    'positions',
    'job_post_list',
    'data',
    'result',
    'body',
  ]) {
    const found = findArray(value[key], depth + 1);
    if (found) return found;
  }
  for (const nested of Object.values(value)) {
    const found = findArray(nested, depth + 1);
    if (found) return found;
  }
  return null;
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function findNumber(value: unknown, keys: readonly string[], depth = 0): number | null {
  if (depth > 4 || !isRecord(value)) return null;
  for (const key of keys) {
    const candidate = Number(value[key]);
    if (Number.isSafeInteger(candidate) && candidate >= 0) return candidate;
  }
  for (const key of ['data', 'result', 'body']) {
    const nested = findNumber(value[key], keys, depth + 1);
    if (nested !== null) return nested;
  }
  return null;
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function parsePage(body: unknown): { readonly items: RecordValue[]; readonly total: number } {
  const items = findArray(body);
  if (!items)
    throw new SourceError('parse_changed', 'Scripted source returned no recognizable job list.');
  const total =
    findNumber(body, [
      'total',
      'totalCount',
      'totalNumber',
      'count',
      'totalNum',
      'job_post_list_count',
    ]) ?? items.length;
  return { items, total };
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function externalId(job: RecordValue): string | null {
  return firstText(job, [
    'id',
    'publishId',
    'positionId',
    'jobId',
    'job_id',
    'reqId',
    'requirementId',
    'positionCode',
    'code',
  ]);
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function title(job: RecordValue): string | null {
  return firstText(job, [
    'title',
    'name',
    'positionName',
    'positionNameOpen',
    'jobName',
    'jobNameNew',
    'postName',
  ]);
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function description(job: RecordValue): string | null {
  const values = [
    'description',
    'jobDuty',
    'workContent',
    'qualification',
    'duty',
    'jobDesc',
    'jobRequire',
    'jobDescription',
    'requirement',
    'responsibility',
    'content',
  ]
    .map((key) => text(job[key]))
    .filter((value): value is string => value !== null);
  return values.length > 0 ? values.join('\n\n') : null;
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function locations(job: RecordValue): string[] {
  const values: string[] = [];
  for (const key of [
    'location',
    'workLocation',
    'workLocationName',
    'workCity',
    'city',
    'workplace',
    'workLocations',
    'workPlace',
    'jobAddress',
    'cityName',
  ]) {
    const value = job[key];
    if (Array.isArray(value)) {
      for (const item of value) {
        const parsed = text(item);
        if (parsed) values.push(parsed);
      }
    } else {
      const parsed = text(value);
      if (parsed) values.push(...parsed.split(/[，,、/]/));
    }
  }
  return values.map((value) => value.trim()).filter((value) => value && value !== '/');
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function publishedAt(job: RecordValue): number | null {
  for (const key of [
    'publishedAt',
    'publishTime',
    'releaseTime',
    'publish_time',
    'createTime',
    'releaseDate',
    'lastUpdateDate',
    'deployDate',
    'modifyTime',
  ]) {
    const value = job[key];
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value;
    if (typeof value === 'string' && value.trim()) {
      const timestamp = Date.parse(value);
      if (Number.isFinite(timestamp)) return timestamp;
    }
  }
  return null;
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function browserRequest(
  definition: ScriptedAdapterDefinition,
  context: {
    readonly requestId: string;
    readonly signal: AbortSignal;
    readonly timeoutMs: number;
  },
): {
  readonly sourceKey: string;
  readonly requestId: string;
  readonly url: string;
  readonly allowedHosts: readonly string[];
  readonly signal: AbortSignal;
  readonly timeoutMs: number;
  readonly maximumPages: number;
  readonly maximumResponseBytes: number;
  readonly listEndpointPath: string;
  readonly responseShape: SourcePageCollectionResponseShape;
} {
  return {
    sourceKey: definition.key,
    requestId: context.requestId,
    url: definition.entryUrl,
    allowedHosts: definition.hosts,
    listEndpointPath: definition.browser?.listEndpointPath ?? '',
    responseShape: definition.browser?.responseShape ?? 'ats-job-posts',
    signal: context.signal,
    // Browser collection covers navigation plus pagination. The ordinary
    // per-request timeout is too short for a multi-page rendered list.
    timeoutMs: Math.max(context.timeoutMs, 120_000),
    maximumPages: 1_000,
    maximumResponseBytes: 2 * 1024 * 1024,
    ...(definition.browser?.pageSize ? { pageSize: definition.browser.pageSize } : {}),
    ...(definition.browser?.operationTimeoutMs
      ? { operationTimeoutMs: definition.browser.operationTimeoutMs }
      : {}),
    ...(definition.browser?.minimumRequestIntervalMs
      ? { minimumRequestIntervalMs: definition.browser.minimumRequestIntervalMs }
      : {}),
  };
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function requestFailure(error: unknown, message: string): SourceError {
  if (error instanceof SourceError) return error;
  return new SourceError('parse_changed', error instanceof ZodError ? message : message, {
    cause: error,
  });
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
export function createScriptedAdapter(
  definition: ScriptedAdapterDefinition,
): JobSourceAdapter<ScriptedConfig, never> {
  const entryUrl = canonicalizeOfficialUrl(definition.entryUrl, definition.hosts);
  const request = (
    context: Parameters<ScriptedAdapterDefinition['request']>[0],
  ): SourceHttpRequest => definition.request(context);

  const parseRecord = (value: unknown): RecordValue => {
    try {
      return definition.recordSchema.parse(value);
    } catch (error) {
      if (error instanceof SourceError) throw error;
      throw new SourceError(
        'parse_changed',
        `${definition.company.name} job record no longer matches the verified schema.`,
        { cause: error },
      );
    }
  };

  const checkRuntimeToken = (config: ScriptedConfig): void => {
    if (definition.requiresRuntimeToken === 'signature' && !config.signature) {
      throw new SourceError(
        'access_blocked',
        `${definition.company.name} requires a provider-issued request signature.`,
      );
    }
    if (
      definition.requiresRuntimeToken === 'xiaohongshu' &&
      (!config.xS || !config.xSCommon || !config.xT)
    ) {
      throw new SourceError(
        'access_blocked',
        '小红书 requires a current anonymous browser session token.',
      );
    }
  };

  return {
    metadata: {
      key: definition.key,
      version: '1.0.0',
      company: definition.company,
      recruitmentType: definition.recruitmentType,
      canonicalEntryUrl: entryUrl,
      officialHosts: [...definition.hosts],
      capabilities: {
        detail: 'inline',
        pagination: 'page',
        transport: definition.transport ?? 'json',
      },
      defaultRateLimit: { requestsPerMinute: 6, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: scriptedConfigSchema,
    /** 执行来源适配器的该项操作。 */
    async *discover(context): AsyncIterable<DiscoveryEvent> {
      if (definition.transport === 'browser') {
        if (!context.page?.collect) {
          throw new SourceError(
            'access_blocked',
            `${definition.company.name} requires a normal browser collection session.`,
          );
        }
        const collection: SourcePageCollection = await context.page.collect(
          browserRequest(definition, context),
        );
        const seen = new Set<string>();
        let discoveredCount = 0;
        let expectedCount: number | null = null;
        let totalChanged = false;
        let duplicate = false;
        let coverage: 'complete' | 'partial' | 'unknown' = collection.coverage;
        for (const collectedPage of collection.pages) {
          if (collectedPage.total !== null) {
            expectedCount ??= collectedPage.total;
            totalChanged ||= expectedCount !== collectedPage.total;
          }
          for (const value of collectedPage.records) {
            const raw = parseRecord(value);
            const id = externalId(raw);
            if (!id)
              throw new SourceError(
                'parse_changed',
                `${definition.company.name} browser record has no stable ID.`,
              );
            if (seen.has(id)) {
              duplicate = true;
              coverage = 'partial';
              continue;
            }
            seen.add(id);
            discoveredCount += 1;
            const sourceUrl = canonicalizeOfficialUrl(
              firstText(raw, ['detailUrl', 'sourceUrl', 'url']) ??
                definition.jobUrl?.(raw, id) ??
                entryUrl,
              definition.hosts,
            );
            const skip = definition.browser?.skipRecord?.(raw);
            yield {
              type: 'job',
              job: { externalJobId: id, sourceUrl, raw, ...(skip ? { skip } : {}) },
            };
          }
          yield { type: 'page', page: collectedPage.page, discoveredCount };
        }
        yield {
          type: 'complete',
          coverage,
          cursor: null,
          pages: collection.pages.length,
          discoveredCount,
          diagnostics: {
            retryable: false,
            ...collection.diagnostics,
            reason: collection.diagnostics?.reason ?? (duplicate ? 'duplicate_ids' : null),
            totalChanged: totalChanged || (collection.diagnostics?.totalChanged ?? false),
            absenceReliable:
              collection.diagnostics?.absenceReliable !== false &&
              coverage === 'complete' &&
              !totalChanged &&
              discoveredCount === expectedCount,
          },
        };
        return;
      }
      checkRuntimeToken(context.config);
      const seen = new Set<string>();
      let page = 1;
      let total = 0;
      let discoveredCount = 0;
      let coverage: 'complete' | 'partial' = 'complete';
      const readCountedPage = definition.readCountedHttpPage;
      const pageCounts: { page: number; total: number; returned: number; duplicateIds: number }[] =
        [];
      const firstPages = new Map<string, number>();
      const duplicateSamples = new Map<string, Set<number>>();
      let duplicateIds = 0;
      let paginationIssue: string | null = null;
      let totalChanged = false;
      let returnedCount = 0;

      for (;;) {
        if (context.signal.aborted)
          throw new SourceError('temporary', 'Scripted source discovery was aborted.');
        const response = await context.http.request({
          ...request({
            config: context.config,
            page,
            requestId: context.requestId,
            signal: context.signal,
            timeoutMs: context.timeoutMs,
          }),
          responseType: 'json',
        });
        let countedPage: ReturnType<NonNullable<typeof readCountedPage>> | undefined;
        try {
          countedPage = readCountedPage?.(response.body);
        } catch (error) {
          throw new SourceError(
            'parse_changed',
            'Official list response has an invalid page shape.',
            {
              cause: error,
            },
          );
        }
        const parsed = countedPage ?? parsePage(response.body);
        if (page === 1) total = parsed.total;
        if (countedPage) {
          const pageSize = context.config.pageSize;
          totalChanged ||= parsed.total !== total;
          if (
            countedPage.page !== page ||
            countedPage.pageSize !== pageSize ||
            parsed.items.length > pageSize
          ) {
            paginationIssue = 'pagination_page_mismatch';
            pageCounts.push({
              page: countedPage.page,
              total: parsed.total,
              returned: parsed.items.length,
              duplicateIds: 0,
            });
            break;
          }
          returnedCount += parsed.items.length;
        } else {
          totalChanged ||= parsed.total !== total;
          if (parsed.items.length > context.config.pageSize) coverage = 'partial';
        }
        const previousDuplicates = duplicateIds;
        for (const value of parsed.items) {
          const raw = parseRecord(value);
          const id = externalId(raw);
          if (!id)
            throw new SourceError(
              'parse_changed',
              `${definition.company.name} returned a job without a stable ID.`,
            );
          if (seen.has(id)) {
            if (countedPage) {
              duplicateIds += 1;
              const pages = duplicateSamples.get(id);
              if (pages) pages.add(page);
              else if (duplicateSamples.size < 20)
                duplicateSamples.set(id, new Set([firstPages.get(id) ?? page, page]));
            } else coverage = 'partial';
            continue;
          }
          seen.add(id);
          if (countedPage) firstPages.set(id, page);
          discoveredCount += 1;
          const sourceUrl = canonicalizeOfficialUrl(
            definition.jobUrl?.(raw, id) ?? entryUrl,
            definition.hosts,
          );
          yield { type: 'job', job: { externalJobId: id, sourceUrl, raw } };
        }
        yield { type: 'page', page, discoveredCount };
        if (countedPage) {
          pageCounts.push({
            page,
            total: parsed.total,
            returned: parsed.items.length,
            duplicateIds: duplicateIds - previousDuplicates,
          });
          // 短页也可能仍有后续数据，只有实际空页才能结束计数。
          if (parsed.items.length === 0) break;
          if (page >= 1_000) {
            paginationIssue = 'maximum_pages_reached';
            break;
          }
          page += 1;
          continue;
        }
        if (parsed.items.length < context.config.pageSize) break;
        if (coverage === 'partial' || page >= 1_000) {
          coverage = 'partial';
          break;
        }
        page += 1;
      }
      if (readCountedPage) {
        yield {
          type: 'complete',
          coverage: paginationIssue === null ? 'complete' : 'partial',
          cursor: null,
          pages: page,
          discoveredCount,
          diagnostics: {
            reason: paginationIssue,
            retryable: false,
            expectedCount: total,
            expectedPages: Math.max(1, Math.ceil(total / context.config.pageSize)),
            fetchedPages: pageCounts.length,
            discoveredCount,
            totalChanged,
            duplicateIds,
            absenceReliable:
              paginationIssue === null &&
              !totalChanged &&
              returnedCount === total &&
              duplicateIds === 0,
            pageCounts,
            duplicateJobSamples: [...duplicateSamples].map(([id, pages]) => ({
              id,
              pages: [...pages],
            })),
          },
        };
        return;
      }
      yield {
        type: 'complete',
        coverage,
        cursor: null,
        pages: page,
        discoveredCount,
        diagnostics: {
          reason: coverage === 'complete' ? null : 'invalid_page_boundary',
          retryable: false,
          expectedCount: total,
          totalChanged,
          absenceReliable: coverage === 'complete' && !totalChanged && discoveredCount === total,
        },
      };
    },
    /** 执行来源适配器的该项操作。 */
    normalize(input, context) {
      return Promise.resolve().then(() => {
        const raw = parseRecord(input.discovered.raw);
        const id = externalId(raw);
        const jobTitle = title(raw);
        const jobDescription = description(raw);
        if (!id || !jobTitle || !jobDescription) {
          throw new SourceError(
            'parse_changed',
            `${definition.company.name} job schema no longer contains required fields.`,
          );
        }
        const timestamp = publishedAt(raw);
        const officialJobUrl = canonicalizeOfficialUrl(
          input.discovered.sourceUrl,
          definition.hosts,
        );
        const taxonomy = normalizeJobTaxonomy(
          firstText(raw, ['jobFamily', 'jobDirection', 'jobCategory', 'jobType']),
        );
        const recruitmentCategory =
          definition.fixedRecruitmentCategory ??
          recruitmentCategoryFor(raw, definition.recruitmentType);
        return {
          job: parseNormalizedJob({
            companyId: context.companyId,
            sourceId: context.sourceId,
            externalJobId: id,
            title: jobTitle,
            department: firstText(raw, ['department', 'positionDept', 'positionDeptName']),
            jobFamily: taxonomy.jobFamily,
            jobSubfamily: taxonomy.jobSubfamily,
            recruitmentCategory,
            locations: locations(raw),
            employmentType:
              firstText(raw, ['employmentType', 'recruitTypeName']) ??
              (recruitmentCategory === 'internship'
                ? '实习'
                : recruitmentCategory === 'campus'
                  ? '校招'
                  : recruitmentCategory === 'social'
                    ? '全职'
                    : null),
            experienceText: firstText(raw, ['experience', 'workYears']),
            educationText: firstText(raw, ['education', 'degree']),
            description: jobDescription,
            detailUrl: officialJobUrl,
            applyUrl: officialJobUrl,
            publishedAt: timestamp === null ? null : utcInstant(timestamp),
          }),
          provenance: {
            title: '$.title|$.name|$.positionName|$.positionNameOpen',
            description: '$.description|$.jobDuty|$.workContent|$.qualification',
            locations: '$.location|$.workLocation|$.workCity',
          },
          sourcePrivateJson: { raw },
        };
      });
    },
    async healthCheck(context): Promise<SourceHealth> {
      const startedAt = Date.now();
      try {
        if (definition.transport === 'browser') {
          if (!context.page?.collect) {
            throw new SourceError(
              'access_blocked',
              `${definition.company.name} requires a normal browser collection session.`,
            );
          }
          const collection = await context.page.collect(browserRequest(definition, context));
          const count = collection.pages.reduce((total, page) => total + page.records.length, 0);
          const ok = count > 0 && collection.coverage === 'complete';
          return {
            status: ok ? 'healthy' : 'degraded',
            checkedAt: Date.now(),
            latencyMs: Date.now() - startedAt,
            signals: [
              {
                key: 'browser_rendered_list',
                ok,
                diagnostic: ok ? null : 'Browser collection was not complete.',
              },
            ],
            errorCategory: null,
          };
        }
        checkRuntimeToken(context.config);
        const response = await context.http.request({
          ...request({
            config: { ...context.config, pageSize: 1 },
            page: 1,
            requestId: context.requestId,
            signal: context.signal,
            timeoutMs: context.timeoutMs,
          }),
          responseType: 'json',
        });
        const parsed = parsePage(response.body);
        const ok = parsed.items.length > 0;
        return {
          status: ok ? 'healthy' : 'degraded',
          checkedAt: Date.now(),
          latencyMs: Date.now() - startedAt,
          signals: [
            {
              key: 'anonymous_scripted_list',
              ok,
              diagnostic: ok ? null : 'Official source returned no jobs.',
            },
          ],
          errorCategory: null,
        };
      } catch (error) {
        const sourceError = requestFailure(
          error,
          `${definition.company.name} list response schema changed.`,
        );
        return {
          status: sourceError.category === 'temporary' ? 'degraded' : 'unhealthy',
          checkedAt: Date.now(),
          latencyMs: Date.now() - startedAt,
          signals: [
            { key: 'anonymous_scripted_list', ok: false, diagnostic: sourceError.safeDiagnostic },
          ],
          errorCategory: sourceError.category,
        };
      }
    },
  };
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
export function appendQuery(
  url: string,
  entries: Readonly<Record<string, string | number | undefined>>,
): string {
  const target = new URL(url);
  for (const [key, value] of Object.entries(entries)) {
    if (value !== undefined) target.searchParams.set(key, String(value));
  }
  return target.toString();
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
export function jsonRequest(input: {
  readonly sourceKey: string;
  readonly requestId: string;
  readonly url: string;
  readonly hosts: readonly string[];
  readonly signal: AbortSignal;
  readonly body: unknown;
  readonly headers?: Readonly<Record<string, string>>;
  readonly timeoutMs: number;
}): SourceHttpRequest {
  return {
    sourceKey: input.sourceKey,
    requestId: input.requestId,
    url: input.url,
    allowedHosts: input.hosts,
    signal: input.signal,
    method: 'POST',
    headers: { 'content-type': 'application/json', ...input.headers },
    body: JSON.stringify(input.body),
    responseType: 'json',
    timeoutMs: input.timeoutMs,
  };
}
