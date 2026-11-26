import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** 拼多多插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000105',
  slug: 'pinduoduo',
  name: '拼多多',
  aliases: ['PDD'],
  industry: '互联网/科技',
  sizeTag: 'medium',
} as const;

/** 拼多多的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'pinduoduo',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000010501',
          slug: 'pinduoduo-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000205',
            slug: 'pinduoduo-intern',
            adapterKey: 'pinduoduo.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://careers.pddglobalhr.com/jobs',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '实习接口匿名返回 2 条职位，分页、稳定 ID 和实习字段归一化已通过 Smoke；社招接口仍不接入。',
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
          id: '018f0000-0000-7000-8200-000000010502',
          slug: 'pinduoduo-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000225',
            slug: 'pinduoduo-campus',
            adapterKey: 'pinduoduo.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://careers.pddglobalhr.com/jobs',
            config: {
              pageSize: 10,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '校园官网 grad 正式岗位匿名 JSON 共两页；总数、唯一 ID、深链与 campus 归一化已于 2026-08-28 通过。',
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
          id: '018f0000-0000-7000-8200-000000010503',
          slug: 'pinduoduo-social',
          type: 'social',
          enabledByDefault: false,
          supportNote:
            '普通 Chrome 空白 profile 首屏加载后 CDP 附加的三轮首页/末页/详情 smoke 已通过；专用 session-driven driver 尚未工程化。',
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000226',
            slug: 'pinduoduo-social',
            adapterKey: 'pinduoduo.social',
            recruitmentType: 'social',
            baseUrl: 'https://careers.pddglobalhr.com/jobs',
            config: {},
            enabledByDefault: false,
            supportStatus: 'blocked',
            supportNote:
              '普通 Chrome 空白 profile 首屏加载后 CDP 附加的三轮首页/末页/详情 smoke 已通过；专用 session-driven driver 尚未工程化。',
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
