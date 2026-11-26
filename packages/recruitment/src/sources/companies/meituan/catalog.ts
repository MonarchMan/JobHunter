import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** 美团插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000106',
  slug: 'meituan',
  name: '美团',
  aliases: ['Meituan'],
  industry: '互联网/科技',
  sizeTag: 'medium',
} as const;

/** 美团的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'meituan',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000010601',
          slug: 'meituan-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000212',
            slug: 'meituan-intern',
            adapterKey: 'meituan.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://zhaopin.meituan.com/web/campus',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '校园页初始化匿名会话后按 jobType=2 直接请求官方 JSON；totalCount/pageSize 响应驱动分页与两页在线 Smoke 已于 2026-08-23 通过。',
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
          id: '018f0000-0000-7000-8200-000000010602',
          slug: 'meituan-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000227',
            slug: 'meituan-campus',
            adapterKey: 'meituan.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://zhaopin.meituan.com/web/campus',
            config: {
              pageSize: 200,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '校园官网 jobType=1 的 185 个正式岗位以单页 200 条完整返回，稳定 jobUnionId、详情与 campus 归一化已于 2026-08-28 通过在线门禁。',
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
          id: '018f0000-0000-7000-8200-000000010603',
          slug: 'meituan-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000206',
            slug: 'meituan-social',
            adapterKey: 'meituan.social',
            recruitmentType: 'social',
            baseUrl: 'https://zhaopin.meituan.com/web/social',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '公开 JSON 列表、详情、24 页全量分页和在线 Smoke 已于 2026-08-21 通过门禁。',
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
