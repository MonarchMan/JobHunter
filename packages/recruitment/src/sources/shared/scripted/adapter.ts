import { parseNormalizedJob } from '@jobhunter/recruitment/domain';
import { utcInstant } from '@jobhunter/common/domain';
import { normalizeJobTaxonomy } from '../normalization/job-taxonomy.js';
import { normalizeRecruitmentCategory } from '../normalization/recruitment-category.js';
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
  type SourcePageCollectionRequest,
  type SourcePageCollectionResponseShape,
  type SourceRequestContext,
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
  /** 仅适用于已校验业务成功、招聘范围和空集合的列表。 */
  readonly allowEmptyList?: boolean;
  readonly browser?: {
    /** 采用请求体重放的站点自行提供已核实的编码转换。 */
    readonly categoryId?: (raw: unknown) => string | null;
    /** 官网列表筛选控件与响应字段成对配置，不改变招聘项目、工作地点或关键词。 */
    readonly direction?: 'category' | 'functionCategory';
    readonly feishuRecruitment?: SourcePageCollectionRequest['feishuRecruitment'];
    readonly listEndpointPath: string;
    readonly responseShape: SourcePageCollectionResponseShape;
    /** 依赖门户分区的来源在消费每页记录前核对实际页面，空页及健康探针也须核对。 */
    readonly assertPageUrl?: (url: string) => void;
    /** 已验证的混合列表按官方分区分流，分页和重复检测仍使用完整原始集合。 */
    readonly includeRecord?: (record: RecordValue) => boolean;
    /** 官网页面后续分页请求沿用来源限流间隔。 */
    readonly minimumRequestIntervalMs?: number;
    /** 由正常浏览器会话重放时使用的列表容量与整轮预算。 */
    readonly pageSize?: number;
    readonly operationTimeoutMs?: number;
    /** 正文解析失败时仅通过官方分类字段核对渠道，不能用标题猜测。 */
    readonly identifyCategory?: (record: RecordValue) => 'internship' | 'campus' | 'social' | null;
    /** 解析后的记录可声明只观察身份，不进入正文处理。 */
    readonly skipRecord?: (record: RecordValue) => DiscoveredJob['skip'];
  };
  readonly requiresRuntimeToken?: 'signature' | 'xiaohongshu';
  readonly recordSchema: { parse(value: unknown): RecordValue };
  /** HTTP 来源必须声明业务成功条件、职位路径与稳定身份，不能猜测响应数组。 */
  readonly identity?: (value: unknown) => string | null;
  /** 集团站点按发布主体分区，排除的单位仍计入官网原始条数和终页检测。 */
  readonly includeHttpRecord?: (record: RecordValue) => boolean;
  /** HTTP 单选协议只在本轮恰好一个目标编码时发送。 */
  readonly httpCategoryId?: (raw: unknown) => string | null;
  readonly readCountedHttpPage?: (body: unknown) => {
    readonly items: unknown[];
    readonly total: number;
    readonly page: number;
    readonly pageSize: number;
    readonly terminal: boolean;
  };
  readonly jobUrl?: (record: RecordValue, externalJobId: string) => string;
  /** 仅核实过独立投递地址的官网显式提供，未发布入口时沿用职位详情。 */
  readonly applyUrl?: (record: RecordValue) => string | null;
  readonly request: (context: {
    readonly categoryId?: string;
    readonly config: ScriptedConfig & { readonly pageSize: number };
    readonly page: number;
    readonly requestId: string;
    readonly signal: AbortSignal;
    readonly timeoutMs: number;
  }) => SourceHttpRequest;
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

/** 固定容量优先于显式配置；两者都没有时保留官网会话的真实页长。 */
function browserRequest(
  definition: ScriptedAdapterDefinition,
  context: SourceRequestContext<ScriptedConfig> & { readonly categoryIds?: readonly string[] },
): SourcePageCollectionRequest {
  const pageSize = definition.browser?.pageSize ?? context.config.pageSize;
  const entry = new URL(definition.entryUrl);
  const direction = definition.browser?.direction;
  if (direction && context.categoryIds?.length)
    entry.searchParams.set(direction, context.categoryIds.join(','));
  return {
    sourceKey: definition.key,
    requestId: context.requestId,
    url: entry.href,
    ...(definition.browser?.categoryId && !direction && context.categoryIds
      ? { categoryIds: context.categoryIds }
      : {}),
    allowedHosts: definition.hosts,
    listEndpointPath: definition.browser?.listEndpointPath ?? '',
    responseShape: definition.browser?.responseShape ?? 'ats-job-posts',
    ...(definition.browser?.feishuRecruitment
      ? { feishuRecruitment: definition.browser.feishuRecruitment }
      : {}),
    signal: context.signal,
    // 单页截止时间和整轮预算独立，等待翻页令牌不挤占下一页的请求时间。
    timeoutMs: context.timeoutMs,
    operationTimeoutMs: definition.browser?.operationTimeoutMs ?? 3600000,
    maximumPages: 1_000,
    maximumResponseBytes: 2 * 1024 * 1024,
    ...(pageSize !== undefined ? { pageSize } : {}),
    ...(definition.browser?.minimumRequestIntervalMs
      ? { minimumRequestIntervalMs: definition.browser.minimumRequestIntervalMs }
      : {}),
  };
}

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function requestFailure(error: unknown, message: string): SourceError {
  if (error instanceof SourceError) return error;
  return new SourceError('parse_changed', message, {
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
      defaultRateLimit: { requestsPerMinute: 12, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: scriptedConfigSchema,
    ...(definition.browser?.categoryId ? { categoryId: definition.browser.categoryId } : {}),
    ...(definition.httpCategoryId
      ? { categoryId: definition.httpCategoryId, singleCategoryOnly: true }
      : {}),
    ...(definition.browser?.direction && !definition.browser.categoryId
      ? {
          categoryId(raw: unknown): string | null {
            const field =
              definition.browser?.direction === 'category' ? 'job_category' : 'job_function';
            const node: unknown = (raw as RecordValue | null)?.[field];
            const id = (node as RecordValue | null)?.id;
            return typeof id === 'string' && /^\d+$/.test(id) ? id : null;
          },
        }
      : {}),
    /** 执行来源适配器的该项操作。 */
    async *discover(context): AsyncIterable<DiscoveryEvent> {
      if (definition.transport === 'browser') {
        if (!context.page?.collect) {
          throw new SourceError(
            'access_blocked',
            `${definition.company.name} requires a normal browser collection session.`,
          );
        }
        const stream = new SourcePageStream(context.page, browserRequest(definition, context));
        const seen = new Set<string>();
        let discoveredCount = 0;
        let expectedCount: number | null = null;
        let totalChanged = false;
        let duplicateIds = 0;
        let unidentified = false;

        for await (const collectedPage of stream) {
          definition.browser?.assertPageUrl?.(collectedPage.url);
          if (collectedPage.total !== null) {
            expectedCount ??= collectedPage.total;
            totalChanged ||= expectedCount !== collectedPage.total;
          }
          for (const value of collectedPage.records) {
            // 列表身份与内容分开校验。保留已知 ID 的损坏行，由同步器逐条隔离。
            const id = text(value.id);
            if (!id) {
              unidentified = true;

              continue;
            }
            if (seen.has(id)) {
              duplicateIds++;
              continue;
            }
            seen.add(id);
            if (definition.browser?.includeRecord && !definition.browser.includeRecord(value))
              continue;
            discoveredCount += 1;
            const sourceUrl = canonicalizeOfficialUrl(
              firstText(value, ['detailUrl', 'sourceUrl', 'url']) ??
                definition.jobUrl?.(value, id) ??
                entryUrl,
              definition.hosts,
            );
            let raw: RecordValue;
            let skip: DiscoveredJob['skip'];
            let category: 'internship' | 'campus' | 'social' | null;
            try {
              raw = parseRecord(value);
              skip = definition.browser?.skipRecord?.(raw);
              category =
                definition.fixedRecruitmentCategory ??
                recruitmentCategoryFor(raw, definition.recruitmentType);
            } catch (error) {
              if (!(error instanceof SourceError && error.cause instanceof ZodError)) throw error;
              raw = value;
              category = definition.browser?.identifyCategory
                ? definition.browser.identifyCategory(value)
                : (definition.fixedRecruitmentCategory ??
                  recruitmentCategoryFor(value, definition.recruitmentType));
            }
            yield {
              type: 'job',
              category,
              job: { externalJobId: id, sourceUrl, raw, ...(skip ? { skip } : {}) },
            };
          }
          yield { type: 'page', page: collectedPage.page, discoveredCount };
        }
        const collection = stream.summary;
        if (definition.browser?.assertPageUrl && collection.fetchedPages === 0)
          throw new SourceError('parse_changed', 'Browser collection has no verified list page.');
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
            reason:
              collection.diagnostics?.reason ??
              (unidentified
                ? 'missing_job_identity'
                : coverage === 'complete'
                  ? null
                  : 'incomplete_collection'),
            expectedCount: definition.browser?.includeRecord ? null : expectedCount,
            discoveredCount,
            fetchedPages: collection.fetchedPages,
            duplicateIds: Math.max(duplicateIds, collection.diagnostics?.duplicateIds ?? 0),
            totalChanged: totalChanged || (collection.diagnostics?.totalChanged ?? false),
            absenceReliable:
              collection.diagnostics?.absenceReliable !== false &&
              !duplicateIds &&
              !collection.diagnostics?.duplicateIds &&
              !collection.diagnostics?.totalChanged &&
              coverage === 'complete' &&
              !totalChanged &&
              seen.size === expectedCount &&
              (seen.size === 0 || discoveredCount > 0),
          },
        };
        return;
      }
      checkRuntimeToken(context.config);
      const config = { ...context.config, pageSize: context.config.pageSize ?? 10 };
      const seen = new Set<string>();
      let page = 1;
      let total = 0;
      let discoveredCount = 0;
      const readCountedPage = definition.readCountedHttpPage;
      const boundary = new PageBoundary();
      if (!readCountedPage || !definition.identity)
        throw new SourceError('invalid_config', 'HTTP list protocol is missing.');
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
            config,
            page,
            ...(definition.httpCategoryId && context.categoryIds?.length === 1
              ? { categoryId: context.categoryIds[0] }
              : {}),
            requestId: context.requestId,
            signal: context.signal,
            timeoutMs: context.timeoutMs,
          }),
          responseType: 'json',
        });
        let parsed: ReturnType<typeof readCountedPage>;
        try {
          parsed = readCountedPage(response.body);
        } catch (error) {
          throw new SourceError(
            'parse_changed',
            'Official list response has an invalid page shape.',
            {
              cause: error,
            },
          );
        }
        if (page === 1) total = parsed.total;
        totalChanged ||= parsed.total !== total;
        if (
          parsed.page !== page ||
          parsed.pageSize !== config.pageSize ||
          parsed.items.length > parsed.pageSize
        ) {
          paginationIssue = 'pagination_page_mismatch';
          pageCounts.push({
            page: parsed.page,
            total: parsed.total,
            returned: parsed.items.length,
            duplicateIds: 0,
          });
          break;
        }
        returnedCount += parsed.items.length;
        const previousDuplicates = duplicateIds;
        const pageIds: (string | null)[] = [];
        for (const raw of parsed.items) {
          const id = definition.identity(raw);
          pageIds.push(id);
          if (!id || !raw || typeof raw !== 'object' || Array.isArray(raw)) {
            paginationIssue = 'missing_job_identity';
            continue;
          }
          if (seen.has(id)) {
            duplicateIds += 1;
            const pages = duplicateSamples.get(id);
            if (pages) pages.add(page);
            else if (duplicateSamples.size < 20)
              duplicateSamples.set(id, new Set([firstPages.get(id) ?? page, page]));
            continue;
          }
          seen.add(id);
          firstPages.set(id, page);
          const record = raw as RecordValue;
          if (definition.includeHttpRecord && !definition.includeHttpRecord(record)) continue;
          discoveredCount += 1;
          const sourceUrl = canonicalizeOfficialUrl(
            definition.jobUrl?.(record, id) ?? entryUrl,
            definition.hosts,
          );
          yield {
            type: 'job',
            category: recruitmentCategoryFor(record, definition.recruitmentType),
            job: { externalJobId: id, sourceUrl, raw },
          };
        }
        yield { type: 'page', page, discoveredCount };
        pageCounts.push({
          page,
          total: parsed.total,
          returned: parsed.items.length,
          duplicateIds: duplicateIds - previousDuplicates,
        });
        const step = boundary.advance(pageIds, parsed.pageSize, !parsed.terminal);
        if (step === 'terminal') break;
        if (step !== 'next') {
          paginationIssue = step;
          break;
        }
        if (page >= 1_000) {
          paginationIssue = 'maximum_pages_reached';
          break;
        }
        page += 1;
      }
      yield {
        type: 'complete',
        coverage: paginationIssue === null ? 'complete' : 'partial',
        cursor: null,
        pages: page,
        discoveredCount,
        diagnostics: {
          reason: paginationIssue,
          retryable: false,
          expectedCount: definition.includeHttpRecord ? null : total,
          expectedPages: Math.max(1, Math.ceil(total / config.pageSize)),
          fetchedPages: pageCounts.length,
          discoveredCount,
          totalChanged,
          duplicateIds,
          absenceReliable:
            paginationIssue === null &&
            !totalChanged &&
            returnedCount === total &&
            (returnedCount === 0 || discoveredCount > 0) &&
            duplicateIds === 0,
          pageCounts,
          duplicateJobSamples: [...duplicateSamples].map(([id, pages]) => ({
            id,
            pages: [...pages],
          })),
        },
      };
    },
    /** 执行来源适配器的该项操作。 */
    normalize(input, context) {
      return Promise.resolve().then(() => {
        const raw = parseRecord(input.discovered.raw);
        const id = definition.identity ? definition.identity(raw) : externalId(raw);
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
        const applyUrl = definition.applyUrl?.(raw);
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
            applyUrl: applyUrl
              ? canonicalizeOfficialUrl(applyUrl, definition.hosts)
              : officialJobUrl,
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
          const collection = await context.page.collect({
            ...browserRequest(definition, context),
            maximumPages: 1,
            probe: true,
            operationTimeoutMs: context.timeoutMs,
          });
          for (const page of collection.pages) definition.browser?.assertPageUrl?.(page.url);
          // 混合列表首条可能属于同一门户的其他场景，只用目标分区样本验证正文结构。
          const records = collection.pages[0]?.records ?? [];
          const include = definition.browser?.includeRecord;
          const sample = include ? records.find(include) : records[0];
          if (sample !== undefined) parseRecord(sample);
          const ok =
            (records.length > 0 ||
              (definition.allowEmptyList === true && collection.pages[0]?.total === 0)) &&
            validProbe(collection);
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
        if (!definition.readCountedHttpPage)
          throw new SourceError('invalid_config', 'HTTP list protocol is missing.');
        const parsed = definition.readCountedHttpPage(response.body);
        const ok =
          parsed.items.length > 0 || (definition.allowEmptyList === true && parsed.total === 0);
        if (parsed.items.length) parseRecord(parsed.items[0]);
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
