import type { CompanySourcePlugin } from '../../catalog/industry-package.js';

/** 百度插件的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000103',
  slug: 'baidu',
  name: '百度',
  aliases: ['Baidu'],
  industry: '互联网/科技',
  sizeTag: 'large',
} as const;

/** 百度的逻辑渠道与物理来源。 */
export const companySourcePlugin: CompanySourcePlugin = {
  key: 'baidu',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000010301',
          slug: 'baidu-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000222',
            slug: 'baidu-intern',
            adapterKey: 'baidu.intern',
            recruitmentType: 'campus',
            baseUrl: 'https://talent.baidu.com/jobs/list?recruitType=INTERN',
            config: {},
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote: '官方 INTERN 分页已验证 458 条，现按记录级招聘类别独立输出。',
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
          id: '018f0000-0000-7000-8200-000000010302',
          slug: 'baidu-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000203',
            slug: 'baidu-campus',
            adapterKey: 'baidu.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://talent.baidu.com/jobs/list?recruitType=INTERN',
            config: {},
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '匿名校园 JSON 接口按实习优先采集；617 条职位、31 页分页、稳定 ID 和字段归一化已通过 Smoke。',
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
          id: '018f0000-0000-7000-8200-000000010303',
          slug: 'baidu-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000223',
            slug: 'baidu-social',
            adapterKey: 'baidu.social',
            recruitmentType: 'social',
            baseUrl: 'https://talent.baidu.com/jobs/list?recruitType=SOCIAL',
            config: {
              pageSize: 20,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '官方 SOCIAL 匿名表单 JSON 完整分页、稳定 postId、岗位级 URL 与字段归一化已于 2026-08-28 通过在线门禁。',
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
