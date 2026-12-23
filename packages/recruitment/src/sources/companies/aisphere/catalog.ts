import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const social = 'https://aisphere.jobs.feishu.cn/join/position/list';

/** 爱诗科技加入我们页面的在招职位和飞书公开门户采用相同的官方职位 ID。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 311,
  slug: 'aisphere',
  // 公开门户的 301 实习与 101 全职分别同步。
  protocol: { kind: 'feishu', direction: 'category' },
  name: '爱诗科技',
  aliases: ['AIsphere', 'PixVerse'],
  industry: '人工智能',
  portals: [
    { sourceId: 1035, supported: true, channel: 'intern', recruitmentType: 'social', url: social },
    { sourceId: 1036, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
