import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 比亚迪公司成员：稳定身份与三个逻辑渠道，不加载采集实现。 */
export const companySourceMember: CompanySourceMember = {
  key: 'byd',
  catalog: [
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000121',
        slug: 'byd',
        name: '比亚迪',
        aliases: ['BYD'],
        industry: '智能汽车',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012101',
        slug: 'byd-intern',
        type: 'intern',
        enabledByDefault: false,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000300',
          slug: 'byd-intern',
          adapterKey: 'byd.intern',
          recruitmentType: 'campus',
          baseUrl: 'https://job.byd.com/portal/pc/#/school/home',
          config: {},
          enabledByDefault: false,
          supportStatus: 'experimental',
          supportNote: '已接入公开官网协议；有界采样不代表全量覆盖，首次同步请手动启用。',
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000121',
        slug: 'byd',
        name: '比亚迪',
        aliases: ['BYD'],
        industry: '智能汽车',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012102',
        slug: 'byd-campus',
        type: 'campus',
        enabledByDefault: false,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000301',
          slug: 'byd-campus',
          adapterKey: 'byd.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://job.byd.com/portal/pc/#/school/home',
          config: {},
          enabledByDefault: false,
          supportStatus: 'experimental',
          supportNote: '已接入公开官网协议；有界采样不代表全量覆盖，首次同步请手动启用。',
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000121',
        slug: 'byd',
        name: '比亚迪',
        aliases: ['BYD'],
        industry: '智能汽车',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012103',
        slug: 'byd-social',
        type: 'social',
        enabledByDefault: false,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000302',
          slug: 'byd-social',
          adapterKey: 'byd.social',
          recruitmentType: 'social',
          baseUrl: 'https://job.byd.com/portal/pc/#/social/socialMainPageSocial',
          config: {},
          enabledByDefault: false,
          supportStatus: 'experimental',
          supportNote: '已接入公开官网协议；有界采样不代表全量覆盖，首次同步请手动启用。',
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
  ],
};
