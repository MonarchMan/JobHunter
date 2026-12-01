import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 大疆纯目录：固定公司与来源身份，未核实渠道不启用。 */
export const companySourceMember: CompanySourceMember = {
  key: 'dji',
  catalog: [
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000127',
        slug: 'dji',
        name: '大疆',
        aliases: ['DJI'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012701',
        slug: 'dji-intern',
        type: 'intern',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000401',
          slug: 'dji-intern',
          adapterKey: 'dji.intern',
          recruitmentType: 'campus',
          baseUrl: 'https://apply.careers.dji.com/social-recruitment/dji/168240',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: null,
          coverageRole: 'required',
          defaultRateLimit: {
            requestsPerMinute: 60,
            burst: 1,
          },
        },
      ],
    },
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000127',
        slug: 'dji',
        name: '大疆',
        aliases: ['DJI'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012702',
        slug: 'dji-campus',
        type: 'campus',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000402',
          slug: 'dji-campus',
          adapterKey: 'dji.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://apply.careers.dji.com/campus-recruitment/dji/143359',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: null,
          coverageRole: 'required',
          defaultRateLimit: {
            requestsPerMinute: 60,
            burst: 1,
          },
        },
      ],
    },
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000127',
        slug: 'dji',
        name: '大疆',
        aliases: ['DJI'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012703',
        slug: 'dji-social',
        type: 'social',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000403',
          slug: 'dji-social',
          adapterKey: 'dji.social',
          recruitmentType: 'social',
          baseUrl: 'https://apply.careers.dji.com/social-recruitment/dji/170070',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: null,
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
