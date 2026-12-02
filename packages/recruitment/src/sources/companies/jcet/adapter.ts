import { z } from 'zod';
import { convert } from 'html-to-text';
import { SourceError, type JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import {
  createInlinePagedJsonAdapter,
  type InlineJobFields,
} from '../../shared/paged-json/adapter.js';
import {
  jcetSapEntry,
  jcetSapDetail,
  jcetSapJobSchema,
  parseJcetSapBody,
  jcetLocation,
} from './protocol.js';

/** 规范化边界再次校验公开职位字段，空正文只允许走观察事件，不进入职位入库。 */
const fieldsSchema = z.object({
  externalJobId: z.string().regex(/^\d+$/),
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  detailUrl: z.url({ protocol: /^https$/ }),
  applyUrl: z.url({ protocol: /^https$/ }).optional(),
  recruitmentCategory: z.enum(['campus', 'social']),
  locations: z.array(z.string()),
  department: z.string().nullable().optional(),
  taxonomyText: z.string().nullable().optional(),
  educationText: z.string().nullable().optional(),
  provenance: z.record(z.string(), z.string()).optional(),
});
/** 输出只包含可公开展示的字段，不把原始浏览器记录强制断言为有效正文。 */
function parseJcetFields(value: unknown): InlineJobFields {
  const parsed = fieldsSchema.safeParse(value);
  if (!parsed.success)
    throw new SourceError('parse_changed', 'JCET public job identity or body differs.');
  return {
    ...parsed.data,
    applyUrl: parsed.data.applyUrl ?? parsed.data.detailUrl,
    department: parsed.data.department ?? null,
    taxonomyText: parsed.data.taxonomyText ?? null,
    educationText: parsed.data.educationText ?? null,
    provenance: parsed.data.provenance ?? {},
  };
}

/** 长电官方校园专题提供完整集合；投递 ID 区分同方向的不同地点，不拆分培养方向。 */
export const jcetCampusEntry = 'https://campus.51job.com/cdkj26/job.html';
/** 去除模板与注释后，仅解析明确岗位区域的正文和官网投递身份。 */
export function parseJcetCampus(html: string): InlineJobFields[] {
  const clean = html.replace(/<!--[\s\S]*?-->/g, '');
  if (!clean.includes('长电') || !clean.includes('校园招聘') || !clean.includes('jobContent'))
    throw new SourceError('parse_changed', 'JCET official campus page changed.');
  const headings = [
    ...clean.matchAll(/<p\b[^>]*class=["']jobname(?:1)?(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/p>/g),
  ];
  if (!headings.length)
    throw new SourceError('parse_changed', 'JCET campus job groups are missing.');
  const jobs: InlineJobFields[] = [];
  const seen = new Set<string>();
  // 1、方向分组提供正文；2、逐个官方投递 ID 保留地点；3、注释中的历史投递不作为岗位。
  for (const [index, heading] of headings.entries()) {
    const section = clean.slice(heading.index + heading[0].length, headings[index + 1]?.index);
    const title = convert(heading[1] ?? '', { wordwrap: false }).trim();
    const content = section.split(/<div\b[^>]*class=["']item["']/)[0] ?? '';
    const description = convert(content, {
      wordwrap: false,
      selectors: [{ selector: 'img', format: 'skip' }],
    }).trim();
    const anchors = [
      ...section.matchAll(
        /<a\b[^>]*href=["'](https:\/\/xyz\.51job\.com\/external\/apply\.aspx\?[^"']+)["'][^>]*>([\s\S]*?)<\/a>/g,
      ),
    ];
    if (!title || !description || !anchors.length)
      throw new SourceError('parse_changed', 'JCET campus group has no verified body or apply ID.');
    for (const anchor of anchors) {
      const url = new URL((anchor[1] ?? '').replace(/&amp;/g, '&'));
      const id = url.searchParams.get('jobid');
      const location = convert(anchor[2] ?? '', {
        wordwrap: false,
        selectors: [{ selector: 'img', format: 'skip' }],
      }).trim();
      if (
        !id ||
        !/^\d+$/.test(id) ||
        url.searchParams.get('ctmid') !== '6628681' ||
        !location ||
        seen.has(id)
      )
        throw new SourceError('parse_changed', 'JCET campus apply identity or location differs.');
      seen.add(id);
      jobs.push({
        externalJobId: id,
        title,
        description,
        detailUrl: url.toString(),
        applyUrl: url.toString(),
        recruitmentCategory: 'campus',
        locations: [jcetLocation(location)],
        educationText: /本科及以上|硕士及以上|博士/.exec(description)?.[0] ?? null,
        taxonomyText: title,
        provenance: {
          title: 'official jobname',
          description: 'official jobinfo',
          recruitmentCategory: 'official campus topic',
          locations: 'official apply location',
        },
      });
    }
  }
  return jobs;
}

/** 只读取完整静态页面，无采样、额外平台检索或未核实的空分类。 */
export function createJcetCampusAdapter(): JobSourceAdapter<Record<string, never>, never> {
  const unavailable = (): never => {
    throw new SourceError('parse_changed', 'JCET requires the verified campus HTML page.');
  };
  const base = createInlinePagedJsonAdapter({
    metadata: {
      key: 'jcet.campus',
      version: '1.0.0',
      company: { slug: 'jcet', name: '长电科技' },
      recruitmentType: 'campus',
      canonicalEntryUrl: jcetCampusEntry,
      officialHosts: ['campus.51job.com', 'xyz.51job.com'],
      capabilities: { detail: 'inline', pagination: 'none', transport: 'html' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: z.object({}).strict(),
    pageSize: () => 1000,
    request: unavailable,
    parsePage: unavailable,
    parseRecord: parseJcetFields,
    fields: (record: InlineJobFields) => record,
  });
  const read = async (context: Parameters<typeof base.discover>[0]): Promise<InlineJobFields[]> => {
    const response = await context.http.request({
      sourceKey: base.metadata.key,
      requestId: context.requestId,
      url: jcetCampusEntry,
      allowedHosts: ['campus.51job.com'],
      signal: context.signal,
      timeoutMs: context.timeoutMs,
      responseType: 'text',
    });
    if (typeof response.body !== 'string') return unavailable();
    return parseJcetCampus(response.body);
  };
  return {
    ...base,
    async *discover(context) {
      const jobs = await read(context);
      for (const job of jobs)
        yield {
          type: 'job' as const,
          job: { externalJobId: job.externalJobId, sourceUrl: job.detailUrl, raw: job },
        };
      yield { type: 'page' as const, page: 1, discoveredCount: jobs.length };
      yield {
        type: 'complete' as const,
        coverage: 'complete' as const,
        cursor: null,
        pages: 1,
        discoveredCount: jobs.length,
        diagnostics: {
          reason: null,
          retryable: false,
          absenceReliable: true,
          expectedCount: jobs.length,
          discoveredCount: jobs.length,
        },
      };
    },
    async healthCheck(context) {
      const start = Date.now();
      try {
        await read({ ...context, cursor: null });
        return {
          status: 'healthy' as const,
          checkedAt: Date.now(),
          latencyMs: Date.now() - start,
          signals: [{ key: 'official_campus_page', ok: true, diagnostic: null }],
          errorCategory: null,
        };
      } catch (error) {
        const e =
          error instanceof SourceError
            ? error
            : new SourceError('temporary', 'JCET official campus request failed.');
        return {
          status: 'unhealthy' as const,
          checkedAt: Date.now(),
          latencyMs: Date.now() - start,
          signals: [{ key: 'official_campus_page', ok: false, diagnostic: e.safeDiagnostic }],
          errorCategory: e.category,
        };
      }
    },
  };
}

/** 用户确认 SAP 通用入口均为社招；每条正文按官方身份核实，不采集候选人字段。 */
export function createJcetSocialAdapter(): JobSourceAdapter<Record<string, never>, never> {
  const unavailable = (): never => {
    throw new SourceError(
      'access_blocked',
      'JCET SAP requires its official anonymous browser client.',
    );
  };
  const base = createInlinePagedJsonAdapter({
    metadata: {
      key: 'jcet.social',
      version: '1.0.0',
      company: { slug: 'jcet', name: '长电科技' },
      recruitmentType: 'social',
      canonicalEntryUrl: jcetSapEntry,
      officialHosts: ['career15.sapsf.cn'],
      capabilities: { detail: 'inline', pagination: 'page', transport: 'browser' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: z.object({}).strict(),
    pageSize: () => 150,
    browser: { listEndpointPath: '/career', responseShape: 'jcet-sap' },
    request: unavailable,
    parsePage: unavailable,
    parseRecord: parseJcetFields,
    fields: (record: InlineJobFields) => record,
  });
  return {
    ...base,
    async *discover(context) {
      if (!context.page?.collect) return unavailable();
      const collection = await context.page.collect({
        sourceKey: 'jcet.social',
        requestId: context.requestId,
        url: jcetSapEntry,
        allowedHosts: ['career15.sapsf.cn'],
        signal: context.signal,
        timeoutMs: 45000,
        maximumPages: 1000,
        maximumResponseBytes: 2 * 1024 * 1024,
        pageSize: 150,
        minimumRequestIntervalMs: 1000,
        listEndpointPath: '/career',
        responseShape: 'jcet-sap',
      });
      const seen = new Set<string>();
      let missingBody = false;
      // 1、完整列表先核实；2、逐条公开详情网络访问在事务外；3、已确认空正文保留已见 ID。
      for (const page of collection.pages) {
        for (const raw of page.records) {
          const job = jcetSapJobSchema.parse(raw);
          if (seen.has(job.id)) continue;
          seen.add(job.id);
          const url = jcetSapDetail(job.id);
          const response = await context.http.request({
            sourceKey: 'jcet.social',
            requestId: context.requestId,
            url,
            allowedHosts: ['career15.sapsf.cn'],
            signal: context.signal,
            timeoutMs: 45000,
            responseType: 'text',
          });
          if (typeof response.body !== 'string')
            throw new SourceError('parse_changed', 'JCET SAP detail is not HTML.');
          const description = parseJcetSapBody(response.body, job.id);
          missingBody ||= !description;
          const fields: InlineJobFields = {
            externalJobId: job.id,
            title: job.title,
            description,
            detailUrl: url,
            recruitmentCategory: 'social',
            locations: job.locations,
            department: job.department,
            taxonomyText: job.taxonomy,
            provenance: {
              description: 'official responsibilities + qualifications',
              recruitmentCategory: 'user verified official social portal',
            },
          };
          yield {
            type: 'job' as const,
            job: {
              externalJobId: job.id,
              sourceUrl: url,
              raw: fields,
              ...(!description
                ? {
                    skip: {
                      reason: 'missing_official_body' as const,
                      recruitmentCategory: 'social' as const,
                    },
                  }
                : {}),
            },
          };
        }
        yield { type: 'page' as const, page: page.page, discoveredCount: seen.size };
      }
      yield {
        type: 'complete' as const,
        coverage:
          missingBody && collection.coverage === 'complete'
            ? ('partial' as const)
            : collection.coverage,
        cursor: null,
        pages: collection.pages.length,
        discoveredCount: seen.size,
        diagnostics: {
          ...collection.diagnostics,
          reason: collection.diagnostics?.reason ?? (missingBody ? 'missing_official_body' : null),
          retryable: collection.diagnostics?.retryable ?? false,
          absenceReliable: !missingBody && collection.diagnostics?.absenceReliable === true,
        },
      };
    },
  };
}
