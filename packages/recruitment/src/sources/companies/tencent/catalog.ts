import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** 腾讯插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000101',
  slug: 'tencent',
  name: '腾讯',
  aliases: ['Tencent'],
  industry: '互联网/科技',
  sizeTag: 'large',
} as const;

/** 腾讯的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'tencent',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000010101',
          slug: 'tencent-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000211',
            slug: 'tencent-intern',
            adapterKey: 'tencent.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://join.qq.com/post.html',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '校园官网匿名 JSON 协议按应届实习、日常实习及青云实习项目筛选；列表 count/pageIndex/pageSize 与详情响应已于 2026-08-23 验证。',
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
          id: '018f0000-0000-7000-8200-000000010102',
          slug: 'tencent-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000248',
            slug: 'tencent-campus',
            adapterKey: 'tencent.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://join.qq.com/post.html',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '校园官网 projectMappingId=1 的应届毕业生列表、完整分页、稳定 postId 与岗位详情已于 2026-08-28 通过匿名在线门禁。',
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
          id: '018f0000-0000-7000-8200-000000010103',
          slug: 'tencent-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000201',
            slug: 'tencent-social',
            adapterKey: 'tencent.social',
            recruitmentType: 'social',
            baseUrl: 'https://careers.tencent.com/search.html',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote: '公开匿名 JSON 列表与详情协议已于 2026-08-20 通过门禁。',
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
