import { z } from 'zod';
import { mokaPageSize } from '../../catalog/official-page-size.js';
import {
  type AdapterRegistry,
  SourceError,
  type JobSourceAdapter,
  type SourcePageClient,
} from '@jobhunter/recruitment/source-contracts';
import { createInlinePagedJsonAdapter } from '../paged-json/adapter.js';
import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import {
  mokaSites,
  mokaEntry,
  parseMokaPublicJob,
  supportsMokaCategory,
  validateMokaCollection,
  type MokaKey,
} from './protocol.js';

/** 仅注册与已核实 Moka 站点及逻辑渠道相符的物理来源，避免实习和校招串用。 */
export function createMokaJobsRuntime(member: CompanySourceMember): CompanySourceRuntime {
  const adapters = member.catalog.flatMap(({ channel, sources }) =>
    sources.map(({ adapterKey }) => {
      const key = adapterKey as MokaKey;
      if (!Object.hasOwn(mokaSites, key) || mokaSites[key].channel !== channel.type)
        throw new TypeError(`Invalid Moka source: ${key}`);
      return [
        key,
        (registry: AdapterRegistry) => {
          registry.register(createMokaAdapter(key));
        },
      ] as const;
    }),
  );
  return { member, adapters: Object.fromEntries(adapters) };
}

/** Moka 浏览器核实官方正文，缺正文保留已见身份并交由同步服务单独计数。 */
export function createMokaAdapter(key: MokaKey): JobSourceAdapter<Record<string, never>, never> {
  const site = mokaSites[key];
  const entry = mokaEntry(key);
  const hosts = [new URL(entry).hostname];
  const category = site.channel === 'intern' ? 'internship' : site.channel;
  const unavailable = (): never => {
    throw new SourceError('access_blocked', 'Moka requires its anonymous official browser client.');
  };
  const base = createInlinePagedJsonAdapter({
    metadata: {
      key,
      version: '1.0.0',
      company: { slug: 'companySlug' in site ? site.companySlug : site.orgId, name: site.name },
      recruitmentType: site.site,
      canonicalEntryUrl: entry,
      officialHosts: hosts,
      capabilities: { detail: 'inline', pagination: 'page', transport: 'browser' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: z.object({}).strict(),
    pageSize: () => mokaPageSize,
    request: unavailable,
    parsePage: unavailable,
    // 已核实企业、成功信封和实际页序的空集合，允许招聘间歇期正常探活。
    allowEmptyList: true,
    browser: {
      listEndpointPath: '/api/outer/ats-apply/website/jobs/v2',
      responseShape: 'moka-public-jobs',
    },
    parseRecord: parseMokaPublicJob,
    ...(supportsMokaCategory(key)
      ? { categoryId: (raw: unknown) => parseMokaPublicJob(raw).categoryId ?? null }
      : {}),
    fields(job) {
      if (job.category !== category || job.status !== 'open' || !job.description.trim())
        throw new SourceError('parse_changed', 'Moka public job category or body differs.');
      return {
        externalJobId: job.id,
        title: job.title,
        description: job.description,
        detailUrl: `${entry.replace('#/jobs', '#/job/')}${job.id}`,
        publishedAtMs: job.publishedAtMs ?? null,
        recruitmentCategory: category,
        locations: job.locations,
        department: job.department,
        educationText: job.education,
        taxonomyText: job.taxonomy,
        employmentType: category === 'internship' ? '实习' : null,
        provenance: {
          title: '$.title',
          description: '$.jobDescription (official detail when missing from list)',
          recruitmentCategory: [
            '$.commitment',
            'projectFolder.name',
            'hireMode',
            ...('projects' in site ? ['projectFolder.id'] : []),
            ...('detailInternCategory' in site ? ['zhineng.name'] : []),
            ...(key === 'jsfund.intern' ? ['siteId'] : []),
            ...('listedInternRole' in site ||
            'detailInternCategory' in site ||
            'explicitInternRole' in site
              ? ['title']
              : []),
          ].join(' + '),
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
        // 探针只验证门户能否返回合法原始列表，不以首屏是否有当前渠道的在招职位判定健康。
        if (request.probe) return all;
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
        // 分流只调整渠道计数。核实为空的职位仍在列表中，沿用原始分页的覆盖和缺失判定。
        return {
          ...all,
          pages,
          diagnostics: {
            ...all.diagnostics,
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
        allowedHosts: hosts,
        signal: context.signal,
        timeoutMs: context.timeoutMs,
        maximumPages: 1000,
        maximumResponseBytes: 2 * 1024 * 1024,
        pageSize: mokaPageSize,
        ...(supportsMokaCategory(key) && context.categoryIds
          ? { categoryIds: context.categoryIds }
          : {}),
        listEndpointPath: '/api/outer/ats-apply/website/jobs/v2',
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
