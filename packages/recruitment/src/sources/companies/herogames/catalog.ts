import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 英雄游戏校园统一入口，包含实习与应届岗位。 */
const campus = 'https://herogames.jobs.feishu.cn/campus/position/list';

/** 英雄游戏仅接入已经核实职位性质的官方门户。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 503,
  slug: 'herogames',
  protocol: { kind: 'feishu' },
  name: '英雄游戏',
  aliases: ['英雄互娱', 'Hero Games'],
  industry: '游戏',
  portals: [
    { sourceId: 1807, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 1808, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1838,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://herogames.jobs.feishu.cn/careers/position/list',
    },
  ],
});
