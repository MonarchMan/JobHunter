import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { FirstPartySourceChannelSeed } from '../../catalog/types.js';
/** 寒武纪的稳定身份，各招聘渠道共用；目录不加载网络或浏览器。 */
const company: FirstPartySourceChannelSeed['company'] = {
  id: '018f0000-0000-7000-8000-000000000142',
  slug: 'cambricon',
  name: '寒武纪',
  aliases: ['Cambricon'],
  industry: '半导体',
  sizeTag: 'large',
};
/** 已核实来源与未核实渠道严格区分，不把未知分类伪装成完整空列表。 */
export const companySourceMember: CompanySourceMember = {
  key: 'cambricon',
  catalog: [
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000014201',
        slug: 'cambricon-intern',
        type: 'intern',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000528',
          slug: 'cambricon-intern',
          adapterKey: 'cambricon.intern',
          recruitmentType: 'campus',
          baseUrl: 'https://app.mokahr.com/campus-recruitment/cambricon/44201#/jobs',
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
        id: '018f0000-0000-7000-8200-000000014202',
        slug: 'cambricon-campus',
        type: 'campus',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000529',
          slug: 'cambricon-campus',
          adapterKey: 'cambricon.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://app.mokahr.com/campus-recruitment/cambricon/44201#/jobs',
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
        id: '018f0000-0000-7000-8200-000000014203',
        slug: 'cambricon-social',
        type: 'social',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000530',
          slug: 'cambricon-social',
          adapterKey: 'cambricon.social',
          recruitmentType: 'social',
          baseUrl: 'https://app.mokahr.com/apply/cambricon/1113#/jobs',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: '官网核实缺正文的岗位保留 ID 并跳过，报告 missing_official_body 警告。',
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
  ],
};
