import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 智平方通用校招和社招。短期的未来领袖专题不作为常设校招入口。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 354,
  slug: 'ai2robotics',
  protocol: { kind: 'feishu' },
  name: '智平方',
  aliases: ['AI² Robotics', '智平方科技'],
  industry: '具身智能',
  portals: [
    {
      sourceId: 1210,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://ai2robotics.jobs.feishu.cn/094992/position/list',
    },
    {
      sourceId: 1211,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://ai2robotics.jobs.feishu.cn/index/position/list',
    },
  ],
});
