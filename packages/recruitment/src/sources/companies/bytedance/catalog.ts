import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** 字节跳动插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000104',
  slug: 'bytedance',
  name: '字节跳动',
  aliases: ['ByteDance'],
  industry: '互联网/科技',
  sizeTag: 'large',
} as const;

/** 字节跳动的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'bytedance',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000010401',
          slug: 'bytedance-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000224',
            slug: 'bytedance-intern',
            adapterKey: 'bytedance.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://jobs.bytedance.com/campus/position',
            config: {},
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '复用校园官网浏览器协议，按记录级类别筛选；独立实习渠道首页/末页/中间页 smoke、样本唯一 ID 与归一化已于 2026-08-28 通过。',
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
          id: '018f0000-0000-7000-8200-000000010402',
          slug: 'bytedance-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000213',
            slug: 'bytedance-campus',
            adapterKey: 'bytedance.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://jobs.bytedance.com/campus/position',
            config: {},
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '正常匿名浏览器访问校园入口返回 200；portal_type=3 的官方 JSON 当前返回 7444 条，包含日常实习、ByteIntern 与大模型人才实习项目。',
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
          id: '018f0000-0000-7000-8200-000000010403',
          slug: 'bytedance-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000204',
            slug: 'bytedance-social',
            adapterKey: 'bytedance.social',
            recruitmentType: 'social',
            baseUrl: 'https://jobs.bytedance.com/experienced/position',
            config: {},
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '匿名浏览器由官网自身脚本生成动态签名；列表响应的 count/limit/offset 分页、稳定 ID、官方详情 URL 和字段归一化已通过 Smoke。',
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
