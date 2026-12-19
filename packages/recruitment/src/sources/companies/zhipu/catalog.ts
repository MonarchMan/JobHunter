import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://app.mokahr.com/campus-recruitment/zphz/148984/#/jobs';
const social = 'https://app.mokahr.com/social-recruitment/zphz/148983/#/jobs';

/** 智谱官网加入我们页面分别指向校园和社会招聘，两个列表实习与正式共存。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 310,
  slug: 'zhipu',
  protocol: { kind: 'moka-card' },
  name: '智谱',
  aliases: ['Z.ai', '智谱华章', '智谱AI'],
  industry: '人工智能',
  portals: [
    { sourceId: 1032, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1043,
      supported: true,
      channel: 'intern',
      partition: 'social',
      recruitmentType: 'social',
      url: social,
    },
    { sourceId: 1033, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 1034, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
