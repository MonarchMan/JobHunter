import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** 京东插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000109',
  slug: 'jd',
  name: '京东',
  aliases: ['JD'],
  industry: '互联网/科技',
  sizeTag: 'medium',
} as const;

/** 京东的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'jd',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000010901',
          slug: 'jd-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000209',
            slug: 'jd-intern',
            adapterKey: 'jd.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://campus.jd.com/#/jobs',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '校园接口匿名返回实习职位，现以独立 intern source 输出；分页、稳定 publishId 和归一化已通过 Smoke。',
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
          id: '018f0000-0000-7000-8200-000000010902',
          slug: 'jd-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000232',
            slug: 'jd-campus',
            adapterKey: 'jd.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://campus.jd.com/#/jobs',
            config: {
              pageSize: 100,
              planIdList: ['47', '56', '57', '58'],
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '校园官网正式岗位计划 47/56/57/58 已独立建模；首页/末页、稳定 publishId 与字段归一化 Smoke 已于 2026-08-28 通过。',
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
          id: '018f0000-0000-7000-8200-000000010903',
          slug: 'jd-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000233',
            slug: 'jd-social',
            adapterKey: 'jd.social',
            recruitmentType: 'social',
            baseUrl: 'https://zhaopin.jd.com/web/job/job_info_list/3',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '匿名社招接口首页与末页 smoke 已于 2026-08-28 通过：总数与末页长度一致、样本 requirementId 唯一且归一化正确。全量采集曾观测到跨页重复。',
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
