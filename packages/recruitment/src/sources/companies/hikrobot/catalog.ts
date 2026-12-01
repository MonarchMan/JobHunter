import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 海康机器人纯目录：固定公司与来源身份，未核实渠道不启用。 */
export const companySourceMember: CompanySourceMember = {
  key: 'hikrobot',
  catalog: [
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000129',
        slug: 'hikrobot',
        name: '海康机器人',
        aliases: ['HIKROBOT'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012901',
        slug: 'hikrobot-intern',
        type: 'intern',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000407',
          slug: 'hikrobot-intern',
          adapterKey: 'hikrobot.intern',
          recruitmentType: 'campus',
          baseUrl: 'https://campushr.hikvision.com/school',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: null,
          coverageRole: 'required',
          defaultRateLimit: {
            requestsPerMinute: 60,
            burst: 1,
          },
        },
        {
          id: '018f0000-0000-7000-8000-000000000408',
          slug: 'hikrobot-intern-social',
          adapterKey: 'hikrobot.intern.social',
          recruitmentType: 'mixed',
          baseUrl: 'https://job.hikrobotics.com/society/index?recruitType=3',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: null,
          coverageRole: 'required',
          defaultRateLimit: {
            requestsPerMinute: 60,
            burst: 1,
          },
        },
      ],
    },
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000129',
        slug: 'hikrobot',
        name: '海康机器人',
        aliases: ['HIKROBOT'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012902',
        slug: 'hikrobot-campus',
        type: 'campus',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000409',
          slug: 'hikrobot-campus',
          adapterKey: 'hikrobot.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://campushr.hikvision.com/school',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: null,
          coverageRole: 'required',
          defaultRateLimit: {
            requestsPerMinute: 60,
            burst: 1,
          },
        },
      ],
    },
    {
      company: {
        id: '018f0000-0000-7000-8000-000000000129',
        slug: 'hikrobot',
        name: '海康机器人',
        aliases: ['HIKROBOT'],
        industry: '智能制造',
        sizeTag: 'large',
      },
      channel: {
        id: '018f0000-0000-7000-8200-000000012903',
        slug: 'hikrobot-social',
        type: 'social',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000410',
          slug: 'hikrobot-social',
          adapterKey: 'hikrobot.social',
          recruitmentType: 'social',
          baseUrl: 'https://job.hikrobotics.com/society/index?recruitType=1',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: null,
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
