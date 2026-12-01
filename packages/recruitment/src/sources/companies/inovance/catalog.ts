import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 汇川技术纯目录：固定公司与来源身份，未核实渠道不启用。 */
export const companySourceMember: CompanySourceMember = {
  key: 'inovance',
  catalog: [
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000128',
        slug: 'inovance',
        name: '汇川技术',
        aliases: ['Inovance'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012801',
        slug: 'inovance-intern',
        type: 'intern',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000404',
          slug: 'inovance-intern',
          adapterKey: 'inovance.intern',
          recruitmentType: 'campus',
          baseUrl: 'https://recruit.inovance.com/intern/jobs',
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
        id: '018f0000-0000-7000-8000-000000000128',
        slug: 'inovance',
        name: '汇川技术',
        aliases: ['Inovance'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012802',
        slug: 'inovance-campus',
        type: 'campus',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000405',
          slug: 'inovance-campus',
          adapterKey: 'inovance.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://recruit.inovance.com/campus/jobs',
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
        id: '018f0000-0000-7000-8000-000000000128',
        slug: 'inovance',
        name: '汇川技术',
        aliases: ['Inovance'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012803',
        slug: 'inovance-social',
        type: 'social',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000406',
          slug: 'inovance-social',
          adapterKey: 'inovance.social',
          recruitmentType: 'social',
          baseUrl: 'https://recruit.inovance.com/social/jobs',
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
