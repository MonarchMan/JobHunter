import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { FirstPartySourceChannelSeed } from '../../catalog/types.js';

/** 中芯国际的稳定公司身份，各招聘渠道共享同一份纯目录数据。 */
const company: FirstPartySourceChannelSeed['company'] = {
  id: '018f0000-0000-7000-8000-000000000133',
  slug: 'smic',
  name: '中芯国际',
  aliases: ['SMIC', '中芯国际集成电路制造有限公司'],
  industry: '半导体',
  sizeTag: 'large',
};

/** 中芯国际的三个官方招聘分区，不加载协议或业务运行时。 */
export const companySourceMember: CompanySourceMember = {
  key: 'smic',
  catalog: [
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000013301',
        slug: 'smic-intern',
        type: 'intern',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000501',
          slug: 'smic-intern',
          adapterKey: 'smic.intern',
          recruitmentType: 'campus',
          baseUrl: 'https://smics.zhiye.com/intern',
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
        id: '018f0000-0000-7000-8200-000000013302',
        slug: 'smic-campus',
        type: 'campus',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000502',
          slug: 'smic-campus',
          adapterKey: 'smic.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://smics.zhiye.com/campus',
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
        id: '018f0000-0000-7000-8200-000000013303',
        slug: 'smic-social',
        type: 'social',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000503',
          slug: 'smic-social',
          adapterKey: 'smic.social',
          recruitmentType: 'social',
          baseUrl: 'https://smics.zhiye.com/social',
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
