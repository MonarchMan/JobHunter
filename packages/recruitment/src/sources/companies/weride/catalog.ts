import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://app.mokahr.com/campus_apply/jingchi/2137#/jobs';
const social = 'https://app.mokahr.com/apply/jingchi/2138#/jobs';

/** 文远知行国内校招、社招由官网分别指向 Moka，按职位性质区分实习。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 812,
  slug: 'weride',
  name: '文远知行',
  industry: '智能汽车',
  aliases: ['WeRide', '广州文远知行科技有限公司'],
  portals: [
    { sourceId: 8121, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    {
      sourceId: 8122,
      supported: true,
      channel: 'intern',
      partition: 'social',
      recruitmentType: 'social',
      url: social,
    },
    { sourceId: 8123, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 8124, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
