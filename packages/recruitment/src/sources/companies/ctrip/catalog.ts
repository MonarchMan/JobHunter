import type { CompanySourceMember } from '../../catalog/industry-package.js';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';

/** 携程的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000119',
  slug: 'ctrip',
  name: '携程',
  aliases: ['携程集团', 'Trip.com Group', 'Ctrip'],
  industry: '互联网/科技',
  sizeTag: 'large',
} as const;

/** 携程的逻辑渠道与物理来源。 */
export const companySourceMember: CompanySourceMember = {
  key: 'ctrip',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000011901',
          slug: 'ctrip-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000259',
            slug: 'ctrip-intern',
            adapterKey: 'ctrip.intern',
            recruitmentType: 'mixed',
            baseUrl: 'https://careers.ctrip.com/#/experienced/jobList?kind=3',
            config: {
              pageSize: officialSyncPageSize,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '2026-09-11 匿名 HTTP 首页/末页及独立详情 smoke 通过；正文内联，category/kind 独立校验。仅当前官网分区，不含未开放留用实习或其他独立品牌站。',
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
          id: '018f0000-0000-7000-8200-000000011902',
          slug: 'ctrip-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000260',
            slug: 'ctrip-campus',
            adapterKey: 'ctrip.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://careers.ctrip.com/#/campus/jobList?kind=1',
            config: {
              pageSize: officialSyncPageSize,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '2026-09-11 匿名 HTTP 首页/末页及独立详情 smoke 通过；正文内联，category/kind 独立校验。仅当前官网分区，不含未开放留用实习或其他独立品牌站。',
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
          id: '018f0000-0000-7000-8200-000000011903',
          slug: 'ctrip-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000258',
            slug: 'ctrip-social',
            adapterKey: 'ctrip.social',
            recruitmentType: 'social',
            baseUrl: 'https://careers.ctrip.com/#/experienced/jobList?kind=1',
            config: {
              pageSize: officialSyncPageSize,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '2026-09-11 匿名 HTTP 首页/末页及独立详情 smoke 通过；正文内联，category/kind 独立校验。仅当前官网分区，不含未开放留用实习或其他独立品牌站。',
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
