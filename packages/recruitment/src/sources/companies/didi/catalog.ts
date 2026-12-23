import type { CompanySourceMember } from '../../catalog/industry-package.js';
import { mokaPageSize, officialSyncPageSize } from '../../catalog/official-page-size.js';

/** 滴滴的纯目录：稳定身份与来源配置在此集中维护。 */
const company = {
  id: '018f0000-0000-7000-8000-000000000118',
  slug: 'didi',
  name: '滴滴',
  aliases: ['DiDi'],
  industry: '互联网/科技',
  sizeTag: 'large',
} as const;

/** 滴滴的逻辑渠道与物理来源。 */
export const companySourceMember: CompanySourceMember = {
  key: 'didi',
  catalog: (
    [
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000011801',
          slug: 'didi-intern',
          type: 'intern',
          enabledByDefault: true,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000255',
            slug: 'didi-intern',
            adapterKey: 'didi.intern',
            recruitmentType: 'mixed',
            baseUrl: 'https://app.mokahr.com/apply/didiglobal/6222#/jobs',
            config: {
              pageSize: mokaPageSize,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '2026-09-11 Moka 原始客户端首页/末页及独立详情 smoke 通过；暂停记录参与分页计数但不作为在招岗位入库，采样 partial。',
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
          id: '018f0000-0000-7000-8200-000000011802',
          slug: 'didi-campus',
          type: 'campus',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000256',
            slug: 'didi-campus',
            adapterKey: 'didi.campus',
            recruitmentType: 'campus',
            baseUrl: 'https://campus.didiglobal.com/campus_apply/didiglobal/96064#/jobs',
            config: {
              pageSize: mokaPageSize,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '2026-09-11 常规校招 Moka 原始客户端首页/末页及独立详情 smoke 通过；校园渠道 required 来源之一，列表正文内联。',
            coverageRole: 'required',
            defaultRateLimit: {
              requestsPerMinute: 12,
              burst: 1,
            },
          },
          {
            id: '018f0000-0000-7000-8000-000000000257',
            slug: 'didi-campus-elite',
            adapterKey: 'didi.campus.elite',
            recruitmentType: 'campus',
            baseUrl: 'https://app.mokahr.com/campus-recruitment/didiglobal/116021#/jobs',
            config: {
              pageSize: mokaPageSize,
            },
            enabledByDefault: false,
            supportStatus: 'experimental',
            supportNote:
              '未来精英归属校招，作为后续验证的 supplemental 来源；当前合法零岗位、无真实详情证据，保持 experimental 默认关闭，不阻断常规校招 supported。',
            coverageRole: 'supplemental',
            defaultRateLimit: {
              requestsPerMinute: 12,
              burst: 1,
            },
          },
        ],
      },
      {
        channel: {
          id: '018f0000-0000-7000-8200-000000011803',
          slug: 'didi-social',
          type: 'social',
          enabledByDefault: false,
          supportNote: null,
        },
        sources: [
          {
            id: '018f0000-0000-7000-8000-000000000254',
            slug: 'didi-social',
            adapterKey: 'didi.social',
            recruitmentType: 'social',
            baseUrl: 'https://talent.didiglobal.com/social/list/1',
            config: {
              pageSize: officialSyncPageSize,
            },
            enabledByDefault: true,
            supportStatus: 'supported',
            supportNote:
              '匿名 HTTP 列表与详情可用；用户手动确认官网第 65 页计数/页长异常后明确验收 supported。已知上游分页缺陷仍报告 partial/invalid_page_boundary，禁止据此执行缺失下线，不代表全量完整性通过。',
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
