import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 小鹏公司成员：稳定身份与三个逻辑渠道，不加载采集实现。 */
export const companySourceMember: CompanySourceMember = {
  key: 'xpeng',
  catalog: [
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000123',
        slug: 'xpeng',
        name: '小鹏',
        aliases: ['XPeng', '小鹏汽车'],
        industry: '智能汽车',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012301',
        slug: 'xpeng-intern',
        type: 'intern',
        enabledByDefault: false,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000306',
          slug: 'xpeng-intern',
          adapterKey: 'xpeng.intern',
          recruitmentType: 'campus',
          baseUrl: 'https://xiaopeng.jobs.feishu.cn/campus/position/list',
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
        id: '018f0000-0000-7000-8000-000000000123',
        slug: 'xpeng',
        name: '小鹏',
        aliases: ['XPeng', '小鹏汽车'],
        industry: '智能汽车',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012302',
        slug: 'xpeng-campus',
        type: 'campus',
        enabledByDefault: false,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000307',
          slug: 'xpeng-campus',
          adapterKey: 'xpeng.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://xiaopeng.jobs.feishu.cn/campus/position/list',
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
        id: '018f0000-0000-7000-8000-000000000123',
        slug: 'xpeng',
        name: '小鹏',
        aliases: ['XPeng', '小鹏汽车'],
        industry: '智能汽车',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012303',
        slug: 'xpeng-social',
        type: 'social',
        enabledByDefault: false,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000308',
          slug: 'xpeng-social',
          adapterKey: 'xpeng.social',
          recruitmentType: 'social',
          baseUrl: 'https://xiaopeng.jobs.feishu.cn/index/position/list',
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
