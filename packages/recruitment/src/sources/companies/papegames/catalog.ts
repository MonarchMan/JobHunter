import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://career.papegames.com/campus/position/list';
const social = 'https://career.papegames.com/social/position/list';

/** 叠纸校园和社会入口分别发布寒假实习与日常实习。依职位性质识别，实习渠道需遍历二者。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 512,
  slug: 'papegames',
  // 叠纸自有域名使用飞书门户，实习性质优先于父类。
  protocol: { kind: 'feishu', direction: 'functionCategory' },
  name: '叠纸游戏',
  aliases: ['Papergames', '叠纸'],
  industry: '游戏',
  portals: [
    { sourceId: 1830, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1831,
      supported: true,
      channel: 'intern',
      recruitmentType: 'social',
      partition: 'social',
      url: social,
    },
    { sourceId: 1832, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 1833, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
