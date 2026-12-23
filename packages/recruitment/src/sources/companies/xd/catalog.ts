import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 心动校招与实习的共用门户。 */
const campus = 'https://xd-legacy.jobs.feishu.cn/117745/position/list';

/** 心动公司官网将社招与校园岗位分区。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 504,
  slug: 'xd',
  protocol: { kind: 'feishu', direction: 'functionCategory' },
  name: '心动公司',
  aliases: ['心动网络', 'XD Inc.'],
  industry: '游戏',
  portals: [
    { sourceId: 1809, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 1810, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1811,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://xd-legacy.jobs.feishu.cn/index/position/list',
    },
  ],
});
