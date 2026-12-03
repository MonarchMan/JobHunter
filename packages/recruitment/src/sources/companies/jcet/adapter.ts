import { z } from 'zod';
import { SourceError, type JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import {
  createInlinePagedJsonAdapter,
  type InlineJobFields,
} from '../../shared/paged-json/adapter.js';
import { jcetSapEntry, jcetSapDetail, jcetSapJobSchema, parseJcetSapBody } from './protocol.js';

/** 规范化边界再次校验公开职位字段，空正文只允许走观察事件，不进入职位入库。 */
const fieldsSchema = z.object({
  externalJobId: z.string().regex(/^\d+$/),
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  detailUrl: z.url({ protocol: /^https$/ }),
  applyUrl: z.url({ protocol: /^https$/ }).optional(),
  recruitmentCategory: z.literal('social'),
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
