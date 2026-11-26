import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** 华为插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000110',
  slug: 'huawei',
  name: '华为',
  aliases: ['Huawei'],
  industry: '互联网/科技',
  sizeTag: 'medium',
} as const;

/** 华为的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'huawei',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000011001',
          slug: 'huawei-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000210',
            slug: 'huawei-intern',
            adapterKey: 'huawei.intern',
            recruitmentType: 'campus',
            baseUrl:
              'https://career.huawei.com/cn/campus-recruitment-job-list?recruitmentType=INTERN',
            config: {},
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '匿名实习页由官网脚本加载 31 条职位；4 页分页、稳定 ID 和字段归一化已通过 Smoke。',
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
          id: '018f0000-0000-7000-8200-000000011002',
          slug: 'huawei-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000234',
            slug: 'huawei-campus',
            adapterKey: 'huawei.campus',
            recruitmentType: 'campus',
            baseUrl:
              'https://career.huawei.com/cn/campus-recruitment-job-list?recruitmentType=INTERN',
            config: {
              pageSize: 100,
              recruitmentType: [],
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '校园官网不带 recruitmentType 时返回正式校招岗位；匿名浏览器首页/中间页/末页、唯一 ID 与 campus 归一化已于 2026-08-28 通过。',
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
          id: '018f0000-0000-7000-8200-000000011003',
          slug: 'huawei-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000235',
            slug: 'huawei-social',
            adapterKey: 'huawei.social',
            recruitmentType: 'social',
            baseUrl: 'https://career.huawei.com/reccampportal/portal5/social-recruitment.html',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '社招官网 newHr 匿名 JSON 当前以每页 2 条完成首页/末页 smoke；总数、唯一 jobId、详情深链与归一化已于 2026-08-28 通过。',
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
