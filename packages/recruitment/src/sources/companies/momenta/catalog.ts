import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** Momenta公司成员：稳定身份与三个逻辑渠道，不加载采集实现。 */
export const companySourceMember: CompanySourceMember = {
  key: 'momenta',
  catalog: [
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000125',
        slug: 'momenta',
        name: 'Momenta',
        aliases: ['初速度'],
        industry: '智能汽车',
        sizeTag: 'medium',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012501',
        slug: 'momenta-intern',
        type: 'intern',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000312',
          slug: 'momenta-intern',
          adapterKey: 'momenta.intern',
          recruitmentType: 'campus',
          baseUrl: 'https://momenta.jobs.feishu.cn/intern/position/list',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: null,
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000125',
        slug: 'momenta',
        name: 'Momenta',
        aliases: ['初速度'],
        industry: '智能汽车',
        sizeTag: 'medium',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012502',
        slug: 'momenta-campus',
        type: 'campus',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000313',
          slug: 'momenta-campus',
          adapterKey: 'momenta.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://momenta.jobs.feishu.cn/campus/position/list',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: null,
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000125',
        slug: 'momenta',
        name: 'Momenta',
        aliases: ['初速度'],
        industry: '智能汽车',
        sizeTag: 'medium',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012503',
        slug: 'momenta-social',
        type: 'social',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000314',
          slug: 'momenta-social',
          adapterKey: 'momenta.social',
          recruitmentType: 'social',
          baseUrl: 'https://momenta.jobs.feishu.cn/talent/position/list',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: null,
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
  ],
};
