import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 波克校园统一入口。 */
const campus = 'https://boke.jobs.feishu.cn/581609/position/list';

/** 波克的校招和实习以独立逻辑渠道共用校园门户。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 501,
  slug: 'boke',
  protocol: {
    kind: 'feishu',
    direction: 'functionCategory',
    directionBySource: { 'boke.social': 'category' },
  },
  name: '波克城市',
  aliases: ['波克', 'BOKE'],
  industry: '游戏',
  portals: [
    { sourceId: 1803, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 1804, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1805,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://boke.jobs.feishu.cn/index/position/list',
    },
  ],
});
