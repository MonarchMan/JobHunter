import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** 小红书插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000108',
  slug: 'xiaohongshu',
  name: '小红书',
  aliases: ['Xiaohongshu', 'RED'],
  industry: '互联网/科技',
  sizeTag: 'medium',
} as const;

/** 小红书的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'xiaohongshu',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000010801',
          slug: 'xiaohongshu-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000230',
            slug: 'xiaohongshu-intern',
            adapterKey: 'xiaohongshu.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://job.xiaohongshu.com/campus/position',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '复用校园官网匿名 JSON，完整遍历物理列表后按记录级类别筛选；独立实习渠道全量、唯一 ID 与归一化门禁已于 2026-08-28 通过。',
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
          id: '018f0000-0000-7000-8200-000000010802',
          slug: 'xiaohongshu-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000208',
            slug: 'xiaohongshu-campus',
            adapterKey: 'xiaohongshu.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://job.xiaohongshu.com/campus/position',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote: '校招列表匿名分页、稳定 ID、字段归一化和在线 Smoke 已通过；默认低频串行。',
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
          id: '018f0000-0000-7000-8200-000000010803',
          slug: 'xiaohongshu-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000231',
            slug: 'xiaohongshu-social',
            adapterKey: 'xiaohongshu.social',
            recruitmentType: 'social',
            baseUrl: 'https://job.xiaohongshu.com/social/position',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '社招官网 pageQueryPosition 匿名 JSON 已独立建模；首页/末页、稳定 positionId 与字段归一化 Smoke 已于 2026-08-28 通过。',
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
