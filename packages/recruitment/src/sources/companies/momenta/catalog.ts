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
        enabledByDefault: false,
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
          enabledByDefault: false,
          supportStatus: 'experimental',
          supportNote: '已接入公开官网协议；有界采样不代表全量覆盖，首次同步请手动启用。',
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
        enabledByDefault: false,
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
          enabledByDefault: false,
          supportStatus: 'experimental',
          supportNote: '已接入公开官网协议；有界采样不代表全量覆盖，首次同步请手动启用。',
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
        enabledByDefault: false,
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
          enabledByDefault: false,
          supportStatus: 'experimental',
          supportNote: '已接入公开官网协议；有界采样不代表全量覆盖，首次同步请手动启用。',
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
  ],
};
