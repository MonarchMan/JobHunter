import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** 小米插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000111',
  slug: 'xiaomi',
  name: '小米',
  aliases: ['Xiaomi'],
  industry: '互联网/科技',
  sizeTag: 'large',
} as const;

/** 小米的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'xiaomi',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000011101',
          slug: 'xiaomi-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000214',
            slug: 'xiaomi-intern',
            adapterKey: 'xiaomi.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://hr.xiaomi.com/website/opportunities.html?project=%E5%AE%9E%E4%B9%A0',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '官网浏览器初始化匿名会话后捕获结构化 JSON；首页/中间页/末页 smoke、样本唯一 jobPostId、深链与归一化已于 2026-08-28 通过。',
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
          id: '018f0000-0000-7000-8200-000000011102',
          slug: 'xiaomi-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000236',
            slug: 'xiaomi-campus',
            adapterKey: 'xiaomi.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://hr.xiaomi.com/website/opportunities.html?project=%E6%A0%A1%E6%8B%9B',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '直接请求官网 type=2 JSON 分页，按 jobPostId 去重并跳过任职要求为空的职位。',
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
          id: '018f0000-0000-7000-8200-000000011103',
          slug: 'xiaomi-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000237',
            slug: 'xiaomi-social',
            adapterKey: 'xiaomi.social',
            recruitmentType: 'social',
            baseUrl: 'https://hr.xiaomi.com/website/opportunities.html',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '直接请求官网 type=1 JSON 分页，按 jobPostId 去重并跳过任职要求为空的职位。',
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
