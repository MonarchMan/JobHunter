import { z } from 'zod';
import { makeNormalizedJob } from '../../src/testing/index.js';
import type { JobSourceAdapter } from '../../src/source-core/contract.js';
import type {
  CompanySourceMember,
  IndustrySourcePackage,
} from '../../src/sources/catalog/industry-package.js';
import type { IndustrySourceRuntime } from '../../src/sources/catalog/runtime.js';
import { companySourceRuntime as didi } from '../../src/sources/companies/didi/runtime.js';

/** 两个测试行业复用滴滴普通校招；智能汽车另含同渠道的专项入口，不启用线上采集。 */
export function overlappingIndustries(): IndustrySourceRuntime[] {
  const campus = didi.member.catalog.find((entry) => entry.channel.type === 'campus');
  if (!campus) throw new Error('Missing Didi campus channel');
  return ['internet-technology', 'smart-auto'].map((key) => {
    const sources = campus.sources.filter(
      (s) => key === 'smart-auto' || s.adapterKey === 'didi.campus',
    );
    const member = { key: didi.member.key, catalog: [{ ...campus, sources }] };
    return {
      manifest: {
        key,
        version: '0.1.0',
        industry: key === 'smart-auto' ? '智能汽车' : '互联网科技',
        companies: [member],
      },
      companies: [
        {
          member,
          adapters: Object.fromEntries(
            Object.entries(didi.adapters).filter(([adapterKey]) =>
              sources.some((s) => s.adapterKey === adapterKey),
            ),
          ),
        },
      ],
    };
  });
}

/** 合成公司使用真实适配器契约，固定返回同一外部 ID 两次验证公共同步去重。 */
export function fixtureIndustry(key: string, sequence: number): IndustrySourceRuntime {
  const id = (offset: number): string =>
    `018f0000-0000-7000-8000-${String(sequence * 10 + offset).padStart(12, '0')}`;
  const member: CompanySourceMember = {
    key,
    catalog: [
      {
        company: { id: id(1), slug: key, name: key, aliases: [], industry: key, sizeTag: 'other' },
        channel: {
          id: id(2),
          slug: `${key}-intern`,
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: id(3),
            slug: `${key}-intern`,
            adapterKey: `${key}.intern`,
            recruitmentType: 'campus',
            baseUrl: 'https://careers.example.com/jobs',
            config: {},
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote: null,
            coverageRole: 'required',
            defaultRateLimit: { requestsPerMinute: 7, burst: 1 },
          },
        ],
      },
    ],
  };
  const manifest: IndustrySourcePackage = {
    key,
    version: '0.1.0',
    industry: key,
    companies: [member],
  };
  return {
    manifest,
    companies: [
      {
        member,
        adapters: {
          [`${key}.intern`](registry) {
            const adapter: JobSourceAdapter = {
              metadata: {
                key: `${key}.intern`,
                version: '1.0.0',
                company: { slug: key, name: key },
                recruitmentType: 'campus',
                canonicalEntryUrl: 'https://careers.example.com/jobs',
                officialHosts: ['careers.example.com'],
                capabilities: { detail: 'inline', pagination: 'page', transport: 'json' },
                defaultRateLimit: { requestsPerMinute: 7, burst: 1 },
                externalIdFingerprintVersion: null,
              },
              configSchema: z.object({}).strict(),
              async *discover() {
                await Promise.resolve();
                for (let index = 0; index < 2; index++)
                  yield {
                    type: 'job',
                    job: {
                      externalJobId: 'job-1',
                      sourceUrl: 'https://careers.example.com/jobs/job-1',
                      raw: { title: '工程实习生' },
                    },
                  };
                yield {
                  type: 'complete',
                  coverage: 'complete',
                  cursor: null,
                  pages: 1,
                  discoveredCount: 2,
                  diagnostics: {
                    reason: null,
                    retryable: false,
                    absenceReliable: false,
                    duplicateIds: 1,
                  },
                };
              },
              normalize(_input, context) {
                return Promise.resolve({
                  job: makeNormalizedJob({
                    companyId: context.companyId,
                    sourceId: context.sourceId,
                    externalJobId: 'job-1',
                    title: `${key}工程实习生`,
                    recruitmentCategory: 'internship',
                  }),
                  provenance: {},
                  sourcePrivateJson: {},
                });
              },
              healthCheck: () =>
                Promise.resolve({
                  status: 'healthy',
                  checkedAt: 1,
                  latencyMs: 0,
                  signals: [],
                  errorCategory: null,
                }),
            };
            registry.register(adapter);
          },
        },
      },
    ],
  };
}
