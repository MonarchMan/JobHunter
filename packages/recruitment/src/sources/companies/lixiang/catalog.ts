import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 理想公司成员：稳定身份与三个逻辑渠道，不加载采集实现。 */
export const companySourceMember: CompanySourceMember = {
  key: 'lixiang',
  catalog: [
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000124',
        slug: 'lixiang',
        name: '理想',
        aliases: ['Li Auto', '理想汽车'],
        industry: '智能汽车',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012401',
        slug: 'lixiang-intern',
        type: 'intern',
        enabledByDefault: false,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000309',
          slug: 'lixiang-intern',
          adapterKey: 'lixiang.intern',
          recruitmentType: 'campus',
          baseUrl: 'https://www.lixiang.com/employ/campus/list.html',
          config: {},
          enabledByDefault: false,
          supportStatus: 'experimental',
          supportNote: '已接入公开官网协议；有界采样不代表全量覆盖，首次同步请手动启用。',
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
        {
          id: '018f0000-0000-7000-8000-000000000318',
          slug: 'lixiang-intern-social',
          adapterKey: 'lixiang.intern.social',
          recruitmentType: 'mixed',
          baseUrl: 'https://www.lixiang.com/employ/social/list.html',
          config: {},
          enabledByDefault: false,
          supportStatus: 'experimental',
          supportNote:
            '社会门户的实习物理来源，按官方招聘类型筛选；独立全量入库验收前保持实验状态。',
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000124',
        slug: 'lixiang',
        name: '理想',
        aliases: ['Li Auto', '理想汽车'],
        industry: '智能汽车',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012402',
        slug: 'lixiang-campus',
        type: 'campus',
        enabledByDefault: false,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000310',
          slug: 'lixiang-campus',
          adapterKey: 'lixiang.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://www.lixiang.com/employ/campus/list.html',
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
        id: '018f0000-0000-7000-8000-000000000124',
        slug: 'lixiang',
        name: '理想',
        aliases: ['Li Auto', '理想汽车'],
        industry: '智能汽车',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012403',
        slug: 'lixiang-social',
        type: 'social',
        enabledByDefault: false,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000311',
          slug: 'lixiang-social',
          adapterKey: 'lixiang.social',
          recruitmentType: 'social',
          baseUrl: 'https://www.lixiang.com/employ/social/list.html',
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
