import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { FirstPartySourceChannelSeed } from '../../catalog/types.js';
/** 海光信息的稳定身份，各招聘渠道共用；目录不加载网络或浏览器。 */
const company: FirstPartySourceChannelSeed['company'] = {
  id: '018f0000-0000-7000-8000-000000000141',
  slug: 'hygon',
  name: '海光信息',
  aliases: ['海光', 'Hygon'],
  industry: '半导体',
  sizeTag: 'large',
};
/** 已核实来源与未核实渠道严格区分，不把未知分类伪装成完整空列表。 */
export const companySourceMember: CompanySourceMember = {
  key: 'hygon',
  catalog: [
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000014101',
        slug: 'hygon-intern',
        type: 'intern',
        enabledByDefault: false,
        supportNote: '官方校招站的实习筛选本次核验无匹配职位，暂不单独接入。',
      },
      sources: [],
    },
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000014102',
        slug: 'hygon-campus',
        type: 'campus',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000531',
          slug: 'hygon-campus',
          adapterKey: 'hygon.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://app.mokahr.com/campus-recruitment/hygon/169939#/jobs',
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
        id: '018f0000-0000-7000-8200-000000014103',
        slug: 'hygon-social',
        type: 'social',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000527',
          slug: 'hygon-social',
          adapterKey: 'hygon.social',
          recruitmentType: 'social',
          baseUrl: 'https://app.mokahr.com/social-recruitment/hygon/169938#/jobs',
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
