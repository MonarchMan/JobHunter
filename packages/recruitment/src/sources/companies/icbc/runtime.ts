import { z } from 'zod';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createScriptedAdapter } from '../../shared/scripted/adapter.js';
import { companySourceMember, sections } from './catalog.js';
import { host, listPath } from './protocol.js';

const recordSchema = z.object({
  id: z.string().regex(/^\d{20}$/u),
  title: z.string().min(1),
  publishedAt: z.number().int().nonnegative().nullish(),
  jobFamily: z.string().min(1),
  department: z.string().min(1),
  description: z.string().min(1),
  workLocations: z.array(z.string()),
});

/** 浏览器交付完整正文，已截止条目只参与原始列表的覆盖核对。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: Object.fromEntries(
    companySourceMember.catalog.flatMap(({ company, channel, sources }) =>
      sources.map((source) => {
        const adapter = createScriptedAdapter({
          key: source.adapterKey,
          company: { name: company.name, slug: company.slug },
          recruitmentType: source.recruitmentType,
          fixedRecruitmentCategory: channel.type === 'intern' ? 'internship' : channel.type,
          entryUrl: source.baseUrl,
          hosts: [host],
          transport: 'browser',
          allowEmptyList: true,
          browser: {
            listEndpointPath: listPath,
            responseShape: 'icbc-jobs',
            pageSize: officialSyncPageSize,
            includeRecord: (row) => row.expired !== true,
          },
          recordSchema,
          jobUrl: (_, id) => sections[channel.type].url + 'postDetail/' + id,
          request() {
            throw new SourceError('invalid_config', 'ICBC requires its official browser page.');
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
