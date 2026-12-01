import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 先导智能纯目录：固定公司与来源身份，未核实渠道不启用。 */
export const companySourceMember: CompanySourceMember = {
  key: 'lead',
  catalog: [
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000131',
        slug: 'lead',
        name: '先导智能',
        aliases: ['LEAD'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000013101',
        slug: 'lead-intern',
        type: 'intern',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000414',
          slug: 'lead-intern',
          adapterKey: 'lead.intern',
          recruitmentType: 'campus',
          baseUrl: 'https://leadchina.zhiye.com/social/jobs',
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
        id: '018f0000-0000-7000-8000-000000000131',
        slug: 'lead',
        name: '先导智能',
        aliases: ['LEAD'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000013102',
        slug: 'lead-campus',
        type: 'campus',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000415',
          slug: 'lead-campus',
          adapterKey: 'lead.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://leadchina.zhiye.com/campus/jobs',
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
        id: '018f0000-0000-7000-8000-000000000131',
        slug: 'lead',
        name: '先导智能',
        aliases: ['LEAD'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000013103',
        slug: 'lead-social',
        type: 'social',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000416',
          slug: 'lead-social',
          adapterKey: 'lead.social',
          recruitmentType: 'social',
          baseUrl: 'https://leadchina.zhiye.com/social/jobs',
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
