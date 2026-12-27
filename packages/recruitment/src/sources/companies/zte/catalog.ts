import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://app.mokahr.com/campus-recruitment/zte/46903#/jobs';

/** 中兴校园门户的实习生和应届生项目使用同一套职位编号，社会招聘独立。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 871,
  slug: 'zte',
  name: '中兴通讯',
  aliases: ['中兴通讯股份有限公司', 'ZTE'],
  industry: '通信',
  protocol: { kind: 'moka-jobs' },
  portals: [
    { sourceId: 8711, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 8712, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 8713,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://app.mokahr.com/social-recruitment/zte/47588#/jobs',
    },
  ],
});
