import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 地平线公司成员：稳定身份与三个逻辑渠道，不加载采集实现。 */
export const companySourceMember: CompanySourceMember = {
  key: 'horizon',
  catalog: [
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000126',
        slug: 'horizon',
        name: '地平线',
        aliases: ['Horizon Robotics'],
        industry: '智能汽车',
        sizeTag: 'medium',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012601',
        slug: 'horizon-intern',
        type: 'intern',
        enabledByDefault: false,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000315',
          slug: 'horizon-intern',
          adapterKey: 'horizon.intern',
          recruitmentType: 'campus',
          baseUrl: 'https://wecruit.hotjob.cn/SU6409ef49bef57c635fd390a6/pb/interns.html',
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
        id: '018f0000-0000-7000-8000-000000000126',
        slug: 'horizon',
        name: '地平线',
        aliases: ['Horizon Robotics'],
        industry: '智能汽车',
        sizeTag: 'medium',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012602',
        slug: 'horizon-campus',
        type: 'campus',
        enabledByDefault: false,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000316',
          slug: 'horizon-campus',
          adapterKey: 'horizon.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://wecruit.hotjob.cn/SU6409ef49bef57c635fd390a6/pb/school.html',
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
        id: '018f0000-0000-7000-8000-000000000126',
        slug: 'horizon',
        name: '地平线',
        aliases: ['Horizon Robotics'],
        industry: '智能汽车',
        sizeTag: 'medium',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012603',
        slug: 'horizon-social',
        type: 'social',
        enabledByDefault: false,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000317',
          slug: 'horizon-social',
          adapterKey: 'horizon.social',
          recruitmentType: 'social',
          baseUrl: 'https://wecruit.hotjob.cn/SU64819a4f2f9d2433ba8b043a/pb/social.html',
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
