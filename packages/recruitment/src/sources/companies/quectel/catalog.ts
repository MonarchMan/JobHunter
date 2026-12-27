import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://app.mokahr.com/campus-recruitment/quectel/65934#/jobs';
export const social = 'https://talent.quectel.com/society';

/** 校园站混发全职和实习，社招由企业官网独立发布。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 891,
  slug: 'quectel',
  name: '移远通信',
  aliases: ['上海移远通信技术股份有限公司', 'Quectel'],
  industry: '通信',
  portals: [
    { sourceId: 8911, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 8912, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 8913, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
