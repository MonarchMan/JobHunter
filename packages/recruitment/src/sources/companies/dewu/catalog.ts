import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** 得物插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000107',
  slug: 'dewu',
  name: '得物',
  aliases: ['Dewu'],
  industry: '互联网/科技',
  sizeTag: 'medium',
} as const;

/** 得物的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'dewu',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000010701',
          slug: 'dewu-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000228',
            slug: 'dewu-intern',
            adapterKey: 'dewu.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://poizon.jobs.feishu.cn/578078/position/list',
            config: {},
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '复用飞书 ATS 校园浏览器协议，按记录级类别筛选；当前列表不超过三页，边界 smoke、样本唯一 ID 与归一化已于 2026-08-28 通过。',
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
          id: '018f0000-0000-7000-8200-000000010702',
          slug: 'dewu-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000207',
            slug: 'dewu-campus',
            adapterKey: 'dewu.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://poizon.jobs.feishu.cn/578078/position/list',
            config: {},
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '校招/实习匿名浏览器由官网自身脚本生成动态签名；列表响应 count/limit/offset、6 个稳定 ID、官方详情 URL 和字段归一化已通过 Smoke。',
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
          id: '018f0000-0000-7000-8200-000000010703',
          slug: 'dewu-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000229',
            slug: 'dewu-social',
            adapterKey: 'dewu.social',
            recruitmentType: 'social',
            baseUrl: 'https://poizon.jobs.feishu.cn/index/position',
            config: {},
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '飞书 ATS Experienced 入口由正常匿名浏览器生成签名；首页/中间页/末页、唯一 ID 与 social 归一化已于 2026-08-28 通过。',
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
