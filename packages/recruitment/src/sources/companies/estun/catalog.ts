import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 埃斯顿纯目录：固定公司与来源身份，未核实渠道不启用。 */
export const companySourceMember: CompanySourceMember = {
  key: 'estun',
  catalog: [
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000130',
        slug: 'estun',
        name: '埃斯顿',
        aliases: ['ESTUN'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000013001',
        slug: 'estun-intern',
        type: 'intern',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000411',
          slug: 'estun-intern',
          adapterKey: 'estun.intern',
          recruitmentType: 'campus',
          baseUrl: 'https://estun1.zhiye.com/social/jobs',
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
        id: '018f0000-0000-7000-8000-000000000130',
        slug: 'estun',
        name: '埃斯顿',
        aliases: ['ESTUN'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000013002',
        slug: 'estun-campus',
        type: 'campus',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000412',
          slug: 'estun-campus',
          adapterKey: 'estun.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://estun1.zhiye.com/campus/jobs',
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
        id: '018f0000-0000-7000-8000-000000000130',
        slug: 'estun',
        name: '埃斯顿',
        aliases: ['ESTUN'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000013003',
        slug: 'estun-social',
        type: 'social',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000413',
          slug: 'estun-social',
          adapterKey: 'estun.social',
          recruitmentType: 'social',
          baseUrl: 'https://estun1.zhiye.com/social/jobs',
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
