import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 豪威集团公司与渠道稳定身份，不加载网络或业务运行时。 */
export const companySourceMember: CompanySourceMember = {
  key: 'omnivision',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000013901',
          slug: 'omnivision-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000519',
            slug: 'omnivision-intern',
            adapterKey: 'omnivision.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://ovt-omnivision.zhiye.com/social/jobs',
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
          id: '018f0000-0000-7000-8200-000000013902',
          slug: 'omnivision-campus',
          type: 'campus',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000520',
            slug: 'omnivision-campus',
            adapterKey: 'omnivision.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://ovt-omnivision.zhiye.com/campus/jobs',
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
          id: '018f0000-0000-7000-8200-000000013903',
          slug: 'omnivision-social',
          type: 'social',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000521',
            slug: 'omnivision-social',
            adapterKey: 'omnivision.social',
            recruitmentType: 'social',
            baseUrl: 'https://ovt-omnivision.zhiye.com/social/jobs',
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
      id: '018f0000-0000-7000-8000-000000000139',
      slug: 'omnivision',
      name: '豪威集团',
      aliases: ['OmniVision', '韦尔股份', '豪威科技'],
      industry: '半导体',
      sizeTag: 'large',
    },
    ...entry,
  })),
};
