import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 极佳科技公开社招入口。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 360,
  slug: 'gigaai',
  protocol: { kind: 'feishu', direction: 'category' },
  name: '极佳科技',
  aliases: ['GigaAI'],
  industry: '具身智能',
  portals: [
    {
      sourceId: 1223,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://gigaai0118.jobs.feishu.cn/index/position/list',
    },
  ],
});
