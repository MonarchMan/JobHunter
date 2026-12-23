import {
  SourceError,
  type JobSourceAdapter,
  type SourcePageClient,
  type SourcePageCollection,
} from '@jobhunter/recruitment/source-contracts';
import { createInlinePagedJsonAdapter } from '../../../shared/paged-json/index.js';
import {
  bilibiliSocialConfigSchema,
  type BilibiliSocialConfig,
  type BilibiliSocialJob,
} from '../social/schemas.js';
import type { SourcePageCollectionResponseShape } from '@jobhunter/recruitment/source-contracts';

/** 三个入口的 postCodeList 字典共用一级编码。只采用实际出现在当前入口的名称。 */
const postCodes = new Map([
  ['技术类', '01'],
  ['大职能类', '02'],
  ['产品运营类', '03'],
  ['设计类', '04'],
  ['内容类', '05'],
  ['文创类', '06'],
  ['市场营销类', '07'],
  ['运营保障类', '08'],
  ['项目管理类', '10'],
  ['游戏类', '11'],
  ['AI类', '13'],
]);

/** 公司公共字段；渠道解析器负责收窄招聘类型与性质。 */
export type BilibiliJob = Omit<BilibiliSocialJob, 'recruitType' | 'positionTypeName'> & {
  recruitType: number;
  positionTypeName: string;
};
/** 渠道协议配置，不包含浏览器或持久化实现。 */
export interface BilibiliChannelOptions {
  channel: 'social' | 'campus' | 'intern';
  entryUrl: string;
  detailBaseUrl: string;
  listEndpointPath: string;
  responseShape: SourcePageCollectionResponseShape;
  parseJob: (value: unknown) => BilibiliJob;
  parsePage: (value: unknown) => { records: BilibiliJob[]; total: number };
}

/** 将官网描述中的 HTML 展示标记转为纯文本，保留段落和换行。 */
export function bilibiliDescriptionText(value: string): string {
  // 1、先去除非正文内容和标签，防止脚本或样式混入匹配文本。
  const text = value
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(?:br\s*\/?|\/p|\/div|\/li)>/gi, '\n')
    .replace(/<[^>]*>/g, '');
  // 2、标签去除后解码实体，输出只用于纯文本，不能重新解释为 HTML。
  const entities: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
  };
  return text
    .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match: string, entity: string) => {
      if (!entity.startsWith('#')) return entities[entity.toLowerCase()] ?? match;
      const code = entity.toLowerCase().startsWith('#x')
        ? Number.parseInt(entity.slice(2), 16)
        : Number(entity.slice(1));
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 官网日期明确按中国标准时间解析，并拒绝日期溢出。 */
function publishedAt(value: string | null | undefined): number | null {
  if (!value) return null;
  const timestamp = Date.parse(`${value.replace(' ', 'T')}+08:00`);
  if (
    !Number.isFinite(timestamp) ||
    new Date(timestamp + 8 * 3600_000).toISOString().slice(0, 19) !== value.replace(' ', 'T')
  ) {
    throw new SourceError('parse_changed', 'Bilibili publication date is invalid.');
  }
  return timestamp;
}

/** 同一套校验同时用于整批探活和逐页发现，跨页只保留页码、总数和身份。 */
function validatedClient(
  page: SourcePageClient | undefined,
  pageSize: number,
  parseJob: BilibiliChannelOptions['parseJob'],
  healthOnly = false,
): SourcePageClient {
  if (!page?.collect)
    throw new SourceError('access_blocked', 'Bilibili requires an anonymous browser session.');
  const collect = page.collect.bind(page);
  return {
    snapshot: page.snapshot.bind(page),
    collect: async (request) => {
      const ids = new Set<string>();
      const pageNumbers = new Set<number>();
      let fetchedPages = 0;
      let duplicateIds = 0;
      const evidence = {
        total: null as number | null,
        totalChanged: false,
        invalidBoundary: false,
        skippedPage: false,
      };
      // 1、验证渠道和页码后才交付，重复与总量变化仅影响缺失判定。
      const validate = (
        input: SourcePageCollection['pages'][number],
      ): SourcePageCollection['pages'][number] => {
        if (!Number.isSafeInteger(input.page) || input.page < 1)
          throw new SourceError('parse_changed', 'Bilibili page number is invalid.');
        if (input.total === null || !Number.isSafeInteger(input.total) || input.total < 0)
          throw new SourceError('parse_changed', 'Bilibili collection has no verified total.');
        evidence.total ??= input.total;
        evidence.totalChanged ||= input.total !== evidence.total;
        fetchedPages++;
        evidence.skippedPage ||= input.page !== fetchedPages;
        evidence.invalidBoundary ||= pageNumbers.has(input.page) || input.records.length > pageSize;
        pageNumbers.add(input.page);
        const records = input.records.map((value) => {
          const job = parseJob(value);
          if (ids.has(job.id)) duplicateIds++;
          ids.add(job.id);
          return job;
        });
        return { ...input, records };
      };
      const deliver = request.onPage;
      const collection = await collect({
        ...request,
        minimumRequestIntervalMs: 5000,
        ...(healthOnly ? { maximumPages: 1 } : {}),
        ...(deliver ? { onPage: (input) => deliver(validate(input)) } : {}),
      });
      // 2、批量驱动在此处校验；流式驱动已逐页校验，返回空数组。
      const pages = collection.pages.map(validate);
      const { total, totalChanged } = evidence;
      const expected = total ?? collection.diagnostics?.expectedCount;
      if (typeof expected !== 'number' || !Number.isSafeInteger(expected) || expected < 0)
        throw new SourceError('parse_changed', 'Bilibili collection has no verified total.');
      const invalidBoundary =
        evidence.invalidBoundary || (collection.coverage === 'complete' && evidence.skippedPage);
      const reason = invalidBoundary
        ? 'invalid_page_boundary'
        : (collection.diagnostics?.reason ??
          (collection.coverage === 'complete' ? null : 'incomplete_collection'));
      return {
        ...collection,
        pages,
        coverage: invalidBoundary ? 'partial' : collection.coverage,
        diagnostics: {
          ...collection.diagnostics,
          reason,
          retryable: collection.diagnostics?.retryable ?? false,
          absenceReliable:
            collection.diagnostics?.absenceReliable !== false &&
            reason === null &&
            !duplicateIds &&
            !totalChanged &&
            ids.size === expected,
          expectedCount: expected,
          discoveredCount: ids.size,
          expectedPages: Math.ceil(expected / pageSize),
          fetchedPages,
          duplicateIds,
          totalChanged,
        },
      };
    },
  };
}

/** B 站渠道工厂：官网列表内联正文，复用受控浏览器分页与公共归一化。 */
export function createBilibiliChannelAdapter(
  options: BilibiliChannelOptions,
): JobSourceAdapter<BilibiliSocialConfig, never> {
  // 1、声明公司协议与字段映射；浏览器驱动仅通过契约调用，不反向导入 Worker。
  const base = createInlinePagedJsonAdapter({
    metadata: {
      key: `bilibili.${options.channel}`,
      version: '1.0.0',
      company: { slug: 'bilibili', name: '哔哩哔哩' },
      recruitmentType: options.channel === 'intern' ? 'campus' : options.channel,
      canonicalEntryUrl: options.entryUrl,
      officialHosts: ['jobs.bilibili.com'],
      capabilities: { detail: 'inline', pagination: 'page', transport: 'browser' },
      defaultRateLimit: { requestsPerMinute: 12, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: bilibiliSocialConfigSchema,
    categoryId: (raw) => postCodes.get(options.parseJob(raw).postCodeName ?? '') ?? null,
    browser: {
      listEndpointPath: options.listEndpointPath,
      responseShape: options.responseShape,
    },
    pageSize: (config) => config.pageSize,
    request: () => {
      throw new SourceError('access_blocked', 'Bilibili requires an anonymous browser session.');
    },
    parsePage: options.parsePage,
    parseRecord: options.parseJob,
    fields: (job) => {
      const description = bilibiliDescriptionText(job.positionDescription);
      if (!description)
        throw new SourceError('parse_changed', 'Bilibili job description is empty.');
      return {
        externalJobId: job.id,
        title: job.positionName,
        description,
        detailUrl: `${options.detailBaseUrl}/${job.id}`,
        taxonomyText: job.postCodeName ?? job.positionName,
        recruitmentCategory: options.channel === 'intern' ? 'internship' : options.channel,
        locations: job.workLocation
          .split(/[、,，;；/]/)
          .map((item) => item.trim())
          .filter(Boolean),
        employmentType: job.positionTypeName,
        publishedAtMs: publishedAt(job.pushTime),
        provenance: {
          title: '$.positionName',
          description: '$.positionDescription',
          locations: '$.workLocation',
          publishedAt: '$.pushTime (Asia/Shanghai)',
        },
      };
    },
  });
  // 2、所有发现均经过 collection 校验；复用公共 normalize 与健康结果结构。
  return {
    ...base,
    discover: (context) =>
      base.discover({
        ...context,
        page: validatedClient(context.page, context.config.pageSize, options.parseJob),
      }),
    healthCheck: (context) =>
      base.healthCheck(
        context.page?.collect
          ? {
              ...context,
              page: validatedClient(context.page, context.config.pageSize, options.parseJob, true),
            }
          : context,
      ),
  };
}
