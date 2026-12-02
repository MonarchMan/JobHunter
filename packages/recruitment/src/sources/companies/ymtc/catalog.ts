import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { FirstPartySourceChannelSeed } from '../../catalog/types.js';

/** 长江存储的稳定公司身份，各招聘渠道共享同一份纯目录数据。 */
const company: FirstPartySourceChannelSeed['company'] = {
  id: '018f0000-0000-7000-8000-000000000134',
  slug: 'ymtc',
  name: '长江存储',
  aliases: ['YMTC', '长江存储科技有限责任公司'],
  industry: '半导体',
  sizeTag: 'large',
};

/** 长江存储的三个官方招聘分区，不加载协议或业务运行时。 */
export const companySourceMember: CompanySourceMember = {
  key: 'ymtc',
  catalog: [
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000013401',
        slug: 'ymtc-intern',
        type: 'intern',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000504',
          slug: 'ymtc-intern',
          adapterKey: 'ymtc.intern',
          recruitmentType: 'campus',
          baseUrl: 'https://ymtc.zhiye.com/social/jobs',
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
        id: '018f0000-0000-7000-8200-000000013402',
        slug: 'ymtc-campus',
        type: 'campus',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000505',
          slug: 'ymtc-campus',
          adapterKey: 'ymtc.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://ymtc.zhiye.com/campus/jobs',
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
        id: '018f0000-0000-7000-8200-000000013403',
        slug: 'ymtc-social',
        type: 'social',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000506',
          slug: 'ymtc-social',
          adapterKey: 'ymtc.social',
          recruitmentType: 'social',
          baseUrl: 'https://ymtc.zhiye.com/social/jobs',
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
