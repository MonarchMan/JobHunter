import { z } from 'zod';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createMokaAdapter } from '../../shared/moka/runtime.js';
import { createInlinePagedJsonAdapter } from '../../shared/paged-json/adapter.js';
import { companySourceMember } from './catalog.js';

/** 分开保留公司在聘页和社招专题的稳定 ID、正文、链接以及官网实际发布的地点。 */
const job = z.object({
  id: z.string().regex(/^\d+$/),
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  location: z.string(),
  department: z.string(),
  education: z.string(),
  employment: z.string(),
  detailUrl: z.url(),
  applyUrl: z.url().optional(),
});
const browserRequired = (): never => {
  throw new SourceError('access_blocked', 'Wanxiang jobs require the official recruitment page.');
};

/** 校招由 Moka 独立发布，官网开放性质的在聘页与公开社招专题分别采集。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: Object.fromEntries(
    companySourceMember.catalog.flatMap(({ channel, sources }) =>
      sources.map((source) => [
        source.adapterKey,
        (registry: Parameters<CompanySourceRuntime['adapters'][string]>[0]) => {
          const company = { slug: 'wanxiang', name: '万向' };
          if (channel.type === 'campus') {
            registry.register(
              createMokaAdapter(company, source.adapterKey, 'campus', source.baseUrl),
            );
            return;
          }
          const project = source.recruitmentType === 'social';
          registry.register(
            createInlinePagedJsonAdapter({
              metadata: {
                key: source.adapterKey,
                version: '1.0.0',
                company,
                canonicalEntryUrl: source.baseUrl,
                officialHosts: project
                  ? ['campus.51job.com', 'jobs.51job.com']
                  : ['www.wanxiang.com.cn'],
                recruitmentType: source.recruitmentType,
                capabilities: {
                  detail: 'inline',
                  pagination: project ? 'page' : 'none',
                  transport: 'browser',
                },
                externalIdFingerprintVersion: null,
                defaultRateLimit: source.defaultRateLimit,
              },
              configSchema: z.object({}).strict(),
              pageSize: () => 500,
              request: browserRequired,
              parsePage: browserRequired,
              browser: {
                listEndpointPath: project ? '/job_list.php' : '/index.php/join',
                responseShape: 'wanxiang-jobs',
                operationTimeoutMs: 1_200_000,
              },
              parseRecord: (raw) => job.parse(raw),
              fields: (row) => ({
                externalJobId: row.id,
                title: row.title,
                description: row.description,
                locations: row.location ? [row.location] : [],
                department: row.department || null,
                educationText: row.education || null,
                employmentType: row.employment || null,
                detailUrl: row.detailUrl,
                applyUrl: row.applyUrl ?? row.detailUrl,
                recruitmentCategory: project ? 'social' : null,
              }),
            }),
          );
        },
      ]),
    ),
  ),
};
