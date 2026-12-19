import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://app.mokahr.com/campus-recruitment/moonshot/148507/#/jobs';
const social = 'https://app.mokahr.com/social-recruitment/moonshot/148506/#/jobs';

/** Kimi 官网的校园、社会招聘入口均有独立的实习职位性质。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 307,
  slug: 'moonshot',
  // 月之暗面使用官方卡片的独立职位性质，忽略名称中的招聘类型词。
  protocol: { kind: 'moka-card' },
  name: '月之暗面',
  aliases: ['Moonshot AI', 'Kimi'],
  industry: '人工智能',
  portals: [
    { sourceId: 1022, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1023,
      supported: true,
      channel: 'intern',
      partition: 'social',
      recruitmentType: 'social',
      url: social,
    },
    { sourceId: 1024, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 1025, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
