import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 阳光电源官网导航确认的独立招聘门户。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 265,
  slug: 'sungrow',
  name: '阳光电源',
  links: {
    intern: {
      'intern-jobs': {
        label: '实习岗位网申',
        url: 'https://app.mokahr.com/social-recruitment/sungrow/94415#/jobs?keyword=实习',
        expiresAt: '2027-01-01T00:00:00+08:00',
      },
    },
  },
  aliases: ['阳光电源股份有限公司'],
  industry: '新能源',
  portals: [
    {
      sourceId: 810,
      supported: true,
      channel: 'social',
      recruitmentType: 'mixed',
      url: 'https://app.mokahr.com/social-recruitment/sungrow/94415#/jobs',
    },
    {
      sourceId: 811,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://app.mokahr.com/campus-recruitment/sungrow/94416#/jobs',
    },
  ],
});
