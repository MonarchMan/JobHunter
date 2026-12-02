import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { FirstPartySourceChannelSeed } from '../../catalog/types.js';
/** 中微公司的稳定身份，各招聘渠道共用；目录不加载网络或浏览器。 */
const company: FirstPartySourceChannelSeed['company'] = {
  id: '018f0000-0000-7000-8000-000000000136',
  slug: 'amec',
  name: '中微公司',
  aliases: ['中微', 'AMEC'],
  industry: '半导体',
  sizeTag: 'large',
};
/** 已核实来源与未核实渠道严格区分，不把未知分类伪装成完整空列表。 */
export const companySourceMember: CompanySourceMember = {
  key: 'amec',
  catalog: [
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000013601',
        slug: 'amec-intern',
        type: 'intern',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000510',
          slug: 'amec-intern',
          adapterKey: 'amec.intern',
          recruitmentType: 'campus',
          baseUrl: 'https://app.mokahr.com/campus-recruitment/amec/146254#/jobs',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: null,
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000013602',
        slug: 'amec-campus',
        type: 'campus',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000511',
          slug: 'amec-campus',
          adapterKey: 'amec.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://app.mokahr.com/campus_apply/amec/4362#/jobs',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: '官网核实缺正文的岗位保留 ID 并跳过，报告 missing_official_body 警告。',
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000013603',
        slug: 'amec-social',
        type: 'social',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000512',
          slug: 'amec-social',
          adapterKey: 'amec.social',
          recruitmentType: 'social',
          baseUrl: 'https://app.mokahr.com/apply/amec/28371#/jobs',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: null,
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
  ],
};
