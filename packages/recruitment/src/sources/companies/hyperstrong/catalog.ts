import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 海博思创官网导航确认的独立招聘门户。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 263,
  slug: 'hyperstrong',
  name: '海博思创',
  aliases: ['北京海博思创科技股份有限公司'],
  industry: '新能源',
  portals: [
    {
      sourceId: 815,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://campus.51job.com/hyperstrong2027/job.html',
    },
    {
      sourceId: 804,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://app.mokahr.com/social-recruitment/hyperstrong/135909#/jobs',
    },
  ],
});
