import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** 网易插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000115',
  slug: 'netease',
  name: '网易',
  aliases: ['NetEase'],
  industry: '互联网/科技',
  sizeTag: 'large',
} as const;

/** 网易的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'netease',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000011501',
          slug: 'netease-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000244',
            slug: 'netease-intern',
            adapterKey: 'netease.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://hr.163.com/job-list.html',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '官网浏览器初始化匿名会话后捕获混合结构化 JSON；首页/中间页/末页 smoke 与记录级实习筛选、样本唯一 ID、深链及归一化已于 2026-08-28 通过。',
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
          id: '018f0000-0000-7000-8200-000000011502',
          slug: 'netease-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000245',
            slug: 'netease-campus-internet',
            adapterKey: 'netease.campus.internet',
            recruitmentType: 'campus',
            baseUrl: 'https://campus.163.com/',
            config: {
              pageSize: 50,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '网易互联网 2027 校招 projectId=103 官方 JSON 两页、唯一 ID、深链与 campus 归一化已于 2026-08-28 通过。',
            coverageRole: 'required',
            defaultRateLimit: {
              requestsPerMinute: 12,
              burst: 1,
            },
          },
          {
            id: '018f0000-0000-7000-8000-000000000246',
            slug: 'netease-campus-games',
            adapterKey: 'netease.campus.games',
            recruitmentType: 'campus',
            baseUrl: 'https://game.campus.163.com/',
            config: {
              pageSize: 50,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '网易互娱 2027 校招 projectId=102 官方 JSON 两页、唯一 ID、深链与 campus 归一化已于 2026-08-28 通过。',
            coverageRole: 'required',
            defaultRateLimit: {
              requestsPerMinute: 12,
              burst: 1,
            },
          },
          {
            id: '018f0000-0000-7000-8000-000000000247',
            slug: 'netease-campus-leihuo',
            adapterKey: 'netease.campus.leihuo',
            recruitmentType: 'campus',
            baseUrl: 'https://leihuo.163.com/campus/',
            config: {
              pageSize: 50,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '网易雷火 2027 校招 project_id=77 官方 JSON 两页、唯一 ehr_job_id、深链与 campus 归一化已于 2026-08-28 通过。',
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
          id: '018f0000-0000-7000-8200-000000011503',
          slug: 'netease-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000218',
            slug: 'netease-social',
            adapterKey: 'netease.social',
            recruitmentType: 'social',
            baseUrl: 'https://hr.163.com/job-list.html',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '官网浏览器初始化匿名会话后捕获混合结构化 JSON；首页/中间页/末页 smoke 与记录级社招筛选、样本唯一 ID、深链及归一化已于 2026-08-28 通过。',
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
