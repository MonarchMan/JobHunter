import { z } from 'zod';
import {
  SourceError,
  type JobSourceAdapter,
  type SourcePageClient,
} from '@jobhunter/recruitment/source-contracts';
import { createInlinePagedJsonAdapter } from '../paged-json/adapter.js';
import {
  mokaSites,
  mokaEntry,
  parseMokaPublicJob,
  validateMokaCollection,
  type MokaKey,
} from './protocol.js';

/** Moka 浏览器核实官方正文，缺正文保留已见身份并交由既有同步规则报告警告。 */
export function createMokaAdapter(key: MokaKey): JobSourceAdapter<Record<string, never>, never> {
  const site = mokaSites[key];
  const entry = mokaEntry(key);
  const category = site.channel === 'intern' ? 'internship' : site.channel;
  const unavailable = (): never => {
    throw new SourceError('access_blocked', 'Moka requires its anonymous official browser client.');
  };
  const base = createInlinePagedJsonAdapter({
    metadata: {
      key,
      version: '1.0.0',
      company: { slug: site.orgId, name: site.name },
      recruitmentType: site.channel === 'social' ? 'social' : 'campus',
      canonicalEntryUrl: entry,
      officialHosts: ['app.mokahr.com'],
      capabilities: { detail: 'inline', pagination: 'page', transport: 'browser' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: z.object({}).strict(),
    pageSize: () => 30,
    request: unavailable,
    parsePage: unavailable,
    browser: {
      listEndpointPath: '/api/outer/ats-apply/website/jobs',
      responseShape: 'moka-public-jobs',
    },
    parseRecord: parseMokaPublicJob,
    fields(job) {
      if (job.category !== category || job.status !== 'open' || !job.description.trim())
        throw new SourceError('parse_changed', 'Moka public job category or body differs.');
      return {
        externalJobId: job.id,
        title: job.title,
        description: job.description,
        detailUrl: `${entry.replace('#/jobs', '#/job/')}${job.id}`,
        recruitmentCategory: category,
        locations: job.locations,
        department: job.department,
        educationText: job.education,
        taxonomyText: job.taxonomy,
        employmentType: category === 'internship' ? '实习' : null,
        provenance: {
          title: '$.title',
          description: '$.jobDescription (official detail when missing from list)',
          recruitmentCategory: '$.commitment + projectFolder.name + hireMode',
        },
      };
    },
  });
  /** 原始分页完整性在筛选前校验；官方类别之外的岗位不混入当前逻辑渠道。 */
  const client = (page: SourcePageClient | undefined): SourcePageClient => {
    if (!page?.collect) return unavailable();
    const collect = page.collect.bind(page);
    return {
      snapshot: page.snapshot.bind(page),
      collect: async (request) => {
        const all = validateMokaCollection(
          await collect({
            ...request,
            timeoutMs: 45000,
            operationTimeoutMs: 3600000,
            minimumRequestIntervalMs: 1000,
          }),
        );
        let count = 0;
        const pages = all.pages.map((p) => ({
          ...p,
          records: p.records.filter((raw) => {
            const job = parseMokaPublicJob(raw);
            const selected = job.status === 'open' && job.category === category;
            if (selected) count++;
            return selected;
          }),
        }));
        const missingBody =
          !request.probe &&
          pages.some((page) => page.records.some((raw) => !parseMokaPublicJob(raw).description));
        return {
          ...all,
          pages,
          coverage: missingBody && all.coverage === 'complete' ? 'partial' : all.coverage,
          diagnostics: {
            ...all.diagnostics,
            reason: all.diagnostics?.reason ?? (missingBody ? 'missing_official_body' : null),
            absenceReliable: !missingBody && all.diagnostics?.absenceReliable === true,
            retryable: false,
            expectedCount: all.coverage === 'complete' ? count : null,
            discoveredCount: count,
          },
        };
      },
    };
  };
  return {
    ...base,
    async *discover(context) {
      const collect = client(context.page).collect;
      if (!collect) return unavailable();
      const collection = await collect({
        sourceKey: key,
        requestId: context.requestId,
        url: entry,
        allowedHosts: ['app.mokahr.com'],
        signal: context.signal,
        timeoutMs: context.timeoutMs,
        maximumPages: 1000,
        maximumResponseBytes: 2 * 1024 * 1024,
        pageSize: 30,
        listEndpointPath: '/api/outer/ats-apply/website/jobs',
        responseShape: 'moka-public-jobs',
      });
      const seen = new Set<string>();
      // 1、原始分页已经复核；2、分类分流后保留所有已见 ID；3、只跳过已确认的官网空正文。
      for (const page of collection.pages) {
        for (const raw of page.records) {
          const job = parseMokaPublicJob(raw);
          if (seen.has(job.id)) continue;
          seen.add(job.id);
          if (!job.description && !job.officialBodyChecked)
            throw new SourceError(
              'parse_changed',
              'Moka empty body has no verified official detail.',
            );
          yield {
            type: 'job' as const,
            job: {
              externalJobId: job.id,
              sourceUrl: `${entry.replace('#/jobs', '#/job/')}${job.id}`,
              raw: job,
              ...(!job.description
                ? {
                    skip: {
                      reason: 'missing_official_body' as const,
                      recruitmentCategory: category,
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
        coverage: collection.coverage,
        cursor: null,
        pages: collection.pages.length,
        discoveredCount: seen.size,
        ...(collection.diagnostics ? { diagnostics: collection.diagnostics } : {}),
      };
    },
    healthCheck: (context) => base.healthCheck({ ...context, page: client(context.page) }),
  };
}
