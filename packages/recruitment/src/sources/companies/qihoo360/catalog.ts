import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** 360插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000114',
  slug: 'qihoo360',
  name: '360',
  aliases: ['Qihoo 360'],
  industry: '互联网/科技',
  sizeTag: 'large',
} as const;

/** 360的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'qihoo360',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000011401',
          slug: 'qihoo360-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000242',
            slug: 'qihoo360-intern',
            adapterKey: 'qihoo360.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://campus.360.cn/',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              'campus.360.cn 已迁移至 360campus.zhiye.com；Category=3 匿名 JSON 两页、唯一 UUID、深链与 internship 归一化已通过。',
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
          id: '018f0000-0000-7000-8200-000000011402',
          slug: 'qihoo360-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000243',
            slug: 'qihoo360-campus',
            adapterKey: 'qihoo360.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://campus.360.cn/',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              'campus.360.cn 已迁移至 360campus.zhiye.com；Category=2 匿名 JSON 两页、唯一 UUID、深链与 campus 归一化已通过。',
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
          id: '018f0000-0000-7000-8200-000000011403',
          slug: 'qihoo360-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000217',
            slug: 'qihoo360-social',
            adapterKey: 'qihoo360.social',
            recruitmentType: 'social',
            baseUrl: 'https://hr.360.cn/hr/list',
            config: {
              pageSize: 10000,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '匿名浏览器列表 JSON 与官方 getjobone 详情 API 均于 2026-08-28 通过；稳定 ID、岗位深链、职责要求和经验字段归一化完成。',
            coverageRole: 'required',
            defaultRateLimit: {
              requestsPerMinute: 6,
              burst: 1,
            },
          },
        ],
      },
    ] as const
  ).map((entry) => ({ company, ...entry })),
};
