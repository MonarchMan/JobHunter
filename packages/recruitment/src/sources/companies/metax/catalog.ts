import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://recruitment.metax-tech.com/campus-recruitment/metax-tech/58131#/jobs';

/** 沐曦校园站的实习与正式岗位共用招聘项目，分流后核对独立详情。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 852,
  slug: 'metax',
  name: '沐曦股份',
  aliases: ['MetaX', '沐曦', '沐曦集成电路（上海）股份有限公司'],
  industry: '半导体',
  protocol: { kind: 'moka-jobs' },
  portals: [
    { sourceId: 8523, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 8521, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 8522,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://recruitment.metax-tech.com/social-recruitment/metax-tech/58147#/jobs',
    },
  ],
});
