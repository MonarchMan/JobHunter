import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { FirstPartySourceChannelSeed } from '../../catalog/types.js';
/** 澜起科技的稳定身份，各招聘渠道共用；目录不加载网络或浏览器。 */
const company: FirstPartySourceChannelSeed['company'] = {
  id: '018f0000-0000-7000-8000-000000000140',
  slug: 'montage',
  name: '澜起科技',
  aliases: ['澜起', 'Montage Technology'],
  industry: '半导体',
  sizeTag: 'large',
};
/** 已核实来源与未核实渠道严格区分，不把未知分类伪装成完整空列表。 */
export const companySourceMember: CompanySourceMember = {
  key: 'montage',
  catalog: [
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000014001',
        slug: 'montage-intern',
        type: 'intern',
        enabledByDefault: false,
        supportNote: '官网仅提供社会/校园招聘栏目，未核实独立实习分类，暂不启用。',
      },
      sources: [],
    },
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000014002',
        slug: 'montage-campus',
        type: 'campus',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000523',
          slug: 'montage-campus',
          adapterKey: 'montage.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://www.montage-tech.com/cn/Open_Positions',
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
        id: '018f0000-0000-7000-8200-000000014003',
        slug: 'montage-social',
        type: 'social',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000524',
          slug: 'montage-social',
          adapterKey: 'montage.social',
          recruitmentType: 'social',
          baseUrl: 'https://www.montage-tech.com/cn/Open_Positions',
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
