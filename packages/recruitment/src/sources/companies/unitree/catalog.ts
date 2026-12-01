import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 宇树科技纯目录：官网入口经用户核验为社招，北森实习和校招尚未接入。 */
export const companySourceMember: CompanySourceMember = {
  key: 'unitree',
  catalog: [
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000132',
        slug: 'unitree',
        name: '宇树科技',
        aliases: ['Unitree'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000013201',
        slug: 'unitree-intern',
        type: 'intern',
        enabledByDefault: false,
        supportNote: '当前仅接入官网社招入口，北森实习招聘来源尚未接入。',
      },
      sources: [],
    },
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000132',
        slug: 'unitree',
        name: '宇树科技',
        aliases: ['Unitree'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000013202',
        slug: 'unitree-campus',
        type: 'campus',
        enabledByDefault: false,
        supportNote: '当前仅接入官网社招入口，北森校园招聘来源尚未接入。',
      },
      sources: [],
    },
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000132',
        slug: 'unitree',
        name: '宇树科技',
        aliases: ['Unitree'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000013203',
        slug: 'unitree-social',
        type: 'social',
        enabledByDefault: true,
        supportNote: '用户已核验官网 position 入口为社招，职位统一归为社招。',
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000417',
          slug: 'unitree-social',
          adapterKey: 'unitree.social',
          recruitmentType: 'social',
          baseUrl: 'https://www.unitree.com/cn/position/',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: '用户已核验官网 position 入口为社招，职位统一归为社招。',
          coverageRole: 'required',
          defaultRateLimit: {
            requestsPerMinute: 60,
            burst: 1,
          },
        },
      ],
    },
  ],
};
