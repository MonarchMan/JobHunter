import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 蔚来公司成员：稳定身份与三个逻辑渠道，不加载采集实现。 */
export const companySourceMember: CompanySourceMember = {
  key: 'nio',
  catalog: [
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000122',
        slug: 'nio',
        name: '蔚来',
        aliases: ['NIO'],
        industry: '智能汽车',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012201',
        slug: 'nio-intern',
        type: 'intern',
        enabledByDefault: false,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000303',
          slug: 'nio-intern',
          adapterKey: 'nio.intern',
          recruitmentType: 'campus',
          baseUrl: 'https://nio.jobs.feishu.cn/campus/position/list',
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
        id: '018f0000-0000-7000-8000-000000000122',
        slug: 'nio',
        name: '蔚来',
        aliases: ['NIO'],
        industry: '智能汽车',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012202',
        slug: 'nio-campus',
        type: 'campus',
        enabledByDefault: false,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000304',
          slug: 'nio-campus',
          adapterKey: 'nio.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://nio.jobs.feishu.cn/campus/position/list',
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
        id: '018f0000-0000-7000-8000-000000000122',
        slug: 'nio',
        name: '蔚来',
        aliases: ['NIO'],
        industry: '智能汽车',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012203',
        slug: 'nio-social',
        type: 'social',
        enabledByDefault: false,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000305',
          slug: 'nio-social',
          adapterKey: 'nio.social',
          recruitmentType: 'social',
          baseUrl: 'https://nio.jobs.feishu.cn/index/position/list',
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
