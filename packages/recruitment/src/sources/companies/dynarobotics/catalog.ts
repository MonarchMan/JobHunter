import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** Dyna Robotics 中文社招官网，同步后沿用本地地区筛选。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 359,
  slug: 'dynarobotics',
  protocol: { kind: 'feishu' },
  name: 'Dyna Robotics',
  aliases: ['Dyna'],
  industry: '具身智能',
  portals: [
    {
      sourceId: 1222,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://dynarobotics.jobs.feishu.cn/index/position/list',
    },
  ],
});
