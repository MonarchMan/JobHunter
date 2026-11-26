import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** 快手插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000116',
  slug: 'kuaishou',
  name: '快手',
  aliases: ['Kuaishou', 'Kwai'],
  industry: '互联网/科技',
  sizeTag: 'large',
} as const;

/** 快手的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'kuaishou',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000011601',
          slug: 'kuaishou-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000251',
            slug: 'kuaishou-intern',
            adapterKey: 'kuaishou.intern',
            recruitmentType: 'mixed',
            baseUrl: 'https://zhaopin.kuaishou.cn/#/official/trainee/',
            config: {
              pageSize: 50,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '2026-09-11 日常实习 C002 无地点过滤，首页/末页及独立详情 smoke 通过；实习逻辑渠道 required 来源之一。',
            coverageRole: 'required',
            defaultRateLimit: {
              requestsPerMinute: 12,
              burst: 1,
            },
          },
          {
            id: '018f0000-0000-7000-8000-000000000252',
            slug: 'kuaishou-intern-campus',
            adapterKey: 'kuaishou.intern.campus',
            recruitmentType: 'mixed',
            baseUrl: 'https://campus.kuaishou.cn/recruit/campus/e/#/campus/jobs',
            config: {
              pageSize: 50,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '2026-09-11 校园官网当前 intern 项目首页/末页及独立详情 smoke 通过；动态发现届次，实习逻辑渠道第二个 required 来源。',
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
          id: '018f0000-0000-7000-8200-000000011602',
          slug: 'kuaishou-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000253',
            slug: 'kuaishou-campus',
            adapterKey: 'kuaishou.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://campus.kuaishou.cn/recruit/campus/e/#/campus/jobs',
            config: {
              pageSize: 50,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '2026-09-11 校园官网当前 fulltime 项目首页/末页及独立详情 smoke 通过；包含快 Star 岗位，不限制岗位类别。',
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
          id: '018f0000-0000-7000-8200-000000011603',
          slug: 'kuaishou-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000250',
            slug: 'kuaishou-social',
            adapterKey: 'kuaishou.social',
            recruitmentType: 'social',
            baseUrl: 'https://zhaopin.kuaishou.cn/#/official/social/',
            config: {
              pageSize: 50,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '2026-09-11 原始官网运行时 C001 + socialr 首页/末页及独立详情 smoke 通过；采样 partial，不运行全量门禁。',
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
