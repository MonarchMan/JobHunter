import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** vivo插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000112',
  slug: 'vivo',
  name: 'vivo',
  aliases: ['Vivo'],
  industry: '互联网/科技',
  sizeTag: 'large',
} as const;

/** vivo的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'vivo',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000011201',
          slug: 'vivo-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000238',
            slug: 'vivo-intern',
            adapterKey: 'vivo.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://hr-campus.vivo.com/jobs',
            config: {
              pageSize: 300,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '校园官网 Category=3 的 92 个实习岗位单页完整返回，稳定 UUID、岗位深链和 internship 归一化已于 2026-08-28 通过匿名在线门禁。',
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
          id: '018f0000-0000-7000-8200-000000011202',
          slug: 'vivo-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000239',
            slug: 'vivo-campus',
            adapterKey: 'vivo.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://hr-campus.vivo.com/jobs',
            config: {
              pageSize: 300,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '校园官网 Category=2 的 164 个正式岗位单页完整返回，稳定 UUID、岗位深链和 campus 归一化已于 2026-08-28 通过匿名在线门禁。',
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
          id: '018f0000-0000-7000-8200-000000011203',
          slug: 'vivo-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000215',
            slug: 'vivo-social',
            adapterKey: 'vivo.social',
            recruitmentType: 'social',
            baseUrl: 'https://hr.vivo.com/jobs',
            config: {
              pageSize: 100,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '公开社招 JSON 的全量分页、稳定 ID、岗位级深链和字段归一化已于 2026-08-28 通过在线门禁。',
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
