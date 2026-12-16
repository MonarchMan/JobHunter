import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 招聘目录与社招采集共用的官网入口，业务集团筛选由适配器指定。 */
export const alibabaSocialBaseUrl = 'https://talent.alibaba.com/off-campus/position-list';

/** 阿里巴巴的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000102',
  slug: 'alibaba',
  name: '阿里巴巴',
  aliases: ['Alibaba'],
  industry: '互联网/科技',
  sizeTag: 'large',
} as const;

/** 阿里巴巴的逻辑渠道与物理来源。 */
export const companySourceMember: CompanySourceMember = {
  key: 'alibaba',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000010201',
          slug: 'alibaba-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000220',
            slug: 'alibaba-intern',
            adapterKey: 'alibaba.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://campus-talent.alibaba.com/campus/position?batchId=100000560002',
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
          id: '018f0000-0000-7000-8200-000000010202',
          slug: 'alibaba-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000202',
            slug: 'alibaba-campus',
            adapterKey: 'alibaba.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://campus-talent.alibaba.com/campus/position?batchId=100000560002',
            config: {},
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '匿名浏览器由官网自身脚本生成运行时请求；339 条职位、34 页分页、稳定 ID 和字段归一化已通过 Smoke。',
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
          id: '018f0000-0000-7000-8200-000000010203',
          slug: 'alibaba-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000221',
            slug: 'alibaba-social',
            adapterKey: 'alibaba.social',
            recruitmentType: 'social',
            baseUrl: alibabaSocialBaseUrl,
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '控股集团官网 off-campus 匿名浏览器 JSON 已独立适配；首页/中间页/末页、唯一 ID、岗位深链与 social 归一化已于 2026-08-28 通过。',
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
