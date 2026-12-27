import { z } from 'zod';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createScriptedAdapter } from '../../shared/scripted/adapter.js';
import { antChannel } from './browser-json.js';
import { companySourceMember } from './catalog.js';

const recordSchema = z
  .object({
    id: z.string().regex(/^\d+$/u),
    name: z.string().trim().min(1),
    description: z.string().nullish(),
    requirement: z.string().nullish(),
    department: z.string().nullish(),
    workLocations: z.array(z.string()).nullish(),
    publishTime: z.string().nullish(),
  })
  .transform((row) => ({ ...row, jobFamily: row.name }));

/** 业务信封和招聘批次均需验证，分流前按完整页面判断是否继续翻页。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: Object.fromEntries(
    companySourceMember.catalog.flatMap(({ company, channel, sources }) =>
      sources.map((source) => {
        const social = channel.type === 'social';
        const adapter = createScriptedAdapter({
          key: source.adapterKey,
          company: { name: company.name, slug: company.slug },
          recruitmentType: source.recruitmentType,
          fixedRecruitmentCategory: channel.type === 'intern' ? 'internship' : channel.type,
          entryUrl: source.baseUrl,
          hosts: ['talent.antgroup.com', 'hrcareersweb.antgroup.com'],
          transport: 'browser',
          allowEmptyList: true,
          browser: {
            listEndpointPath: '/api/' + (social ? 'social' : 'campus') + '/position/search',
            responseShape: 'antgroup-jobs',
            // 两个官网入口都拒绝 50 和 100 条请求。
            pageSize: Math.min(officialSyncPageSize, 20),
            minimumRequestIntervalMs: 1000,
            includeRecord(row) {
              const actual = antChannel(row);
              if ((actual === 'social') !== social)
                throw new SourceError('parse_changed', 'Ant recruitment channel differs.');
              return actual === channel.type;
            },
          },
          recordSchema,
          request() {
            throw new SourceError('invalid_config', 'Ant requires its official browser page.');
          },
        });
        return [
          source.adapterKey,
          (registry) => {
            registry.register({
              ...adapter,
              metadata: { ...adapter.metadata, defaultRateLimit: source.defaultRateLimit },
            });
          },
        ];
      }),
    ),
  ),
};
