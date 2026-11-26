import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** OPPO插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000113',
  slug: 'oppo',
  name: 'OPPO',
  aliases: ['Oppo'],
  industry: '互联网/科技',
  sizeTag: 'large',
} as const;

/** OPPO的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'oppo',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000011301',
          slug: 'oppo-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000216',
            slug: 'oppo-intern',
            adapterKey: 'oppo.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://careers.oppo.com/university/oppo/campus/post',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              'Intern 项目 29 的全量分页、稳定 ID、岗位级深链和字段归一化已于 2026-08-28 通过在线门禁。',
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
          id: '018f0000-0000-7000-8200-000000011302',
          slug: 'oppo-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000240',
            slug: 'oppo-campus',
            adapterKey: 'oppo.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://careers.oppo.com/university/oppo/campus/post',
            config: {
              pageSize: 300,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '校园官网 Graduate 项目 30 与 doctor 项目 31 共 140 个岗位单页完整返回，稳定 idRecruitPosition、岗位深链与 campus 归一化已于 2026-08-28 通过匿名在线门禁。',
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
          id: '018f0000-0000-7000-8200-000000011303',
          slug: 'oppo-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000241',
            slug: 'oppo-social',
            adapterKey: 'oppo.social',
            recruitmentType: 'social',
            baseUrl: 'https://career.oppo.com/recruitment/post?recruitType=SOCIAL-RECRUITMENT',
            config: {
              pageSize: 200,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '社招官网匿名 ATS API 返回 139 个岗位，单页完整返回，稳定 positionId、岗位深链与字段归一化已于 2026-08-28 通过在线门禁。',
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
