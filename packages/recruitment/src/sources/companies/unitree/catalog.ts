import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 宇树科技纯目录：固定公司与来源身份，未核实渠道不启用。 */
export const companySourceMember: CompanySourceMember = {
  key: 'unitree',
  catalog: [
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000132',
        slug: 'unitree',
        name: '宇树科技',
        aliases: ['Unitree'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000013201',
        slug: 'unitree-intern',
        type: 'intern',
        enabledByDefault: false,
        supportNote: '官网未提供可核实的独立招聘类型，通用职位见社会渠道下的混合来源。',
      },
      sources: [],
    },
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000132',
        slug: 'unitree',
        name: '宇树科技',
        aliases: ['Unitree'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000013202',
        slug: 'unitree-campus',
        type: 'campus',
        enabledByDefault: false,
        supportNote: '官网未提供可核实的独立招聘类型，通用职位见社会渠道下的混合来源。',
      },
      sources: [],
    },
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000132',
        slug: 'unitree',
        name: '宇树科技',
        aliases: ['Unitree'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000013203',
        slug: 'unitree-social',
        type: 'social',
        enabledByDefault: true,
        supportNote: '官网通用招聘，招聘类型未公开释义；职位保留未分类，不能视为仅社招。',
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000417',
          slug: 'unitree-social',
          adapterKey: 'unitree.social',
          recruitmentType: 'mixed',
          baseUrl: 'https://www.unitree.com/cn/position/',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: '官网通用招聘，招聘类型未公开释义；职位保留未分类，不能视为仅社招。',
          coverageRole: 'required',
          defaultRateLimit: {
            requestsPerMinute: 60,
            burst: 1,
          },
        },
      ],
    },
  ],
};
