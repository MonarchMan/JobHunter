import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 北京智明星通官网分别提供校招投递和社招职位两个飞书入口。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 502,
  slug: 'elex',
  protocol: { kind: 'feishu', directionBySource: { 'elex.social': 'category' } },
  name: '智明星通',
  aliases: ['北京智明星通科技股份有限公司', 'ELEX'],
  industry: '游戏',
  portals: [
    {
      sourceId: 1837,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://elex-work.jobs.feishu.cn/campus/position/list',
    },
    {
      sourceId: 1806,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://elex-work.jobs.feishu.cn/recruitment/position/list',
    },
  ],
});
