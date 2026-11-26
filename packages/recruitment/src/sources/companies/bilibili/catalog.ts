import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** 哔哩哔哩插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000117',
  slug: 'bilibili',
  name: '哔哩哔哩',
  aliases: ['B站', 'Bilibili'],
  industry: '互联网/科技',
  sizeTag: 'large',
} as const;

/** 哔哩哔哩的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'bilibili',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000011701',
          slug: 'bilibili-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000265',
            slug: 'bilibili-intern',
            adapterKey: 'bilibili.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://jobs.bilibili.com/campus/positions?type=0',
            config: {
              pageSize: 50,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote: '匿名校园列表内联正文；独立类别校验、请求容量分页及 partial 下线保护。',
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
          id: '018f0000-0000-7000-8200-000000011702',
          slug: 'bilibili-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000264',
            slug: 'bilibili-campus',
            adapterKey: 'bilibili.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://jobs.bilibili.com/campus/positions',
            config: {
              pageSize: 50,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote: '匿名校园列表内联正文；独立类别校验、请求容量分页及 partial 下线保护。',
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
          id: '018f0000-0000-7000-8200-000000011703',
          slug: 'bilibili-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000249',
            slug: 'bilibili-social',
            adapterKey: 'bilibili.social',
            recruitmentType: 'social',
            baseUrl: 'https://jobs.bilibili.com/social/positions',
            config: {
              pageSize: 50,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '2026-09-11 生产适配器匿名浏览器首页/末页和详情 smoke 通过；按请求容量计算分页，列表内联职责要求，采样报告 partial。',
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
