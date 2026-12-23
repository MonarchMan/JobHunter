import type { CompanySourceMember } from '../../catalog/industry-package.js';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';

/** 米哈游的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000120',
  slug: 'mihoyo',
  name: '米哈游',
  aliases: ['miHoYo'],
  industry: '互联网/科技',
  sizeTag: 'large',
} as const;

/** 米哈游的逻辑渠道与物理来源。 */
export const companySourceMember: CompanySourceMember = {
  key: 'mihoyo',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000012001',
          slug: 'mihoyo-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000262',
            slug: 'mihoyo-intern',
            adapterKey: 'mihoyo.intern',
            recruitmentType: 'mixed',
            baseUrl: 'https://jobs.mihoyo.com/#/campus/position',
            config: {
              pageSize: officialSyncPageSize,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '2026-09-11 匿名 HTTP 首尾页/真实详情 smoke 通过；hireType 与职位性质分区，不固定项目年份。实习范围为校园实习专项；required 详情失败不写占位，采样保留 partial。',
            coverageRole: 'required',
            defaultRateLimit: {
              requestsPerMinute: 12,
              burst: 1,
            },
          },
        ],
      },
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000012002',
          slug: 'mihoyo-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000263',
            slug: 'mihoyo-campus',
            adapterKey: 'mihoyo.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://jobs.mihoyo.com/#/campus/position',
            config: {
              pageSize: officialSyncPageSize,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '2026-09-11 匿名 HTTP 首尾页/真实详情 smoke 通过；hireType 与职位性质分区，不固定项目年份。实习范围为校园实习专项；required 详情失败不写占位，采样保留 partial。',
            coverageRole: 'required',
            defaultRateLimit: {
              requestsPerMinute: 12,
              burst: 1,
            },
          },
        ],
      },
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000012003',
          slug: 'mihoyo-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000261',
            slug: 'mihoyo-social',
            adapterKey: 'mihoyo.social',
            recruitmentType: 'social',
            baseUrl: 'https://jobs.mihoyo.com/#/position',
            config: {
              pageSize: officialSyncPageSize,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '2026-09-11 匿名 HTTP 首尾页/真实详情 smoke 通过；hireType 与职位性质分区，不固定项目年份。实习范围为校园实习专项；required 详情失败不写占位，采样保留 partial。',
            coverageRole: 'required',
            defaultRateLimit: {
              requestsPerMinute: 12,
              burst: 1,
            },
          },
        ],
      },
    ] as const
  ).map((entry) => ({ company, ...entry })),
};
