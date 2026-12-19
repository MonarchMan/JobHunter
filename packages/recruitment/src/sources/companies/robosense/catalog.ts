import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://app.mokahr.com/campus-recruitment/robosense/';
const social = 'https://app.mokahr.com/social-recruitment/robosense/';
const talent = campus + '141961#/jobs';

/** 常规实习与社招门户有重叠，天才罗伯特项目另有独立的校园和实习职位。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 826,
  slug: 'robosense',
  name: '速腾聚创',
  industry: '智能汽车',
  aliases: ['RoboSense', '深圳市速腾聚创科技有限公司'],
  portals: [
    {
      sourceId: 8261,
      supported: true,
      channel: 'intern',
      recruitmentType: 'social',
      url: social + '118867#/jobs',
    },
    {
      sourceId: 8262,
      supported: true,
      channel: 'intern',
      partition: 'talent',
      recruitmentType: 'campus',
      url: talent,
    },
    {
      sourceId: 8263,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: campus + '69887#/jobs',
    },
    {
      sourceId: 8264,
      supported: true,
      channel: 'campus',
      partition: 'talent',
      recruitmentType: 'campus',
      url: talent,
    },
    {
      sourceId: 8265,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: social + '77883#/jobs',
    },
  ],
});
