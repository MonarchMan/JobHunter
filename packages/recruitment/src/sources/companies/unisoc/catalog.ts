import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 紫光展锐公司与渠道稳定身份，不加载网络或业务运行时。 */
export const companySourceMember: CompanySourceMember = {
  key: 'unisoc',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000013801',
          slug: 'unisoc-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000516',
            slug: 'unisoc-intern',
            adapterKey: 'unisoc.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://wecruit.hotjob.cn/SU629649680dcad452299568a2/pb/interns.html',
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
        channel: {
          id: '018f0000-0000-7000-8200-000000013802',
          slug: 'unisoc-campus',
          type: 'campus',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000517',
            slug: 'unisoc-campus',
            adapterKey: 'unisoc.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://wecruit.hotjob.cn/SU629649680dcad452299568a2/pb/school.html',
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
        channel: {
          id: '018f0000-0000-7000-8200-000000013803',
          slug: 'unisoc-social',
          type: 'social',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000518',
            slug: 'unisoc-social',
            adapterKey: 'unisoc.social',
            recruitmentType: 'social',
            baseUrl: 'https://wecruit.hotjob.cn/SU650d409e6202cc7d7a295264/pb/social.html',
            config: {},
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote: null,
            coverageRole: 'required',
            defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
          },
        ],
      },
    ] as const
  ).map((entry) => ({
    company: {
      id: '018f0000-0000-7000-8000-000000000138',
      slug: 'unisoc',
      name: '紫光展锐',
      aliases: ['UNISOC', '展锐'],
      industry: '半导体',
      sizeTag: 'large',
    },
    ...entry,
  })),
};
