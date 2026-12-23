import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://hr-jobs.sensetime.com/edu/position/list';

/** 商汤自有招聘域名的 edu 分区同时发布实习生与校园正式职位。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 305,
  slug: 'sensetime',
  // 商汤按职位性质筛选，不根据人才项目名判断招聘类型。
  protocol: { kind: 'feishu', directionBySource: { 'sensetime.social': 'category' } },
  name: '商汤科技',
  aliases: ['SenseTime', '商汤'],
  industry: '人工智能',
  portals: [
    { sourceId: 1017, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 1018, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1019,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://hr-jobs.sensetime.com/exp/position/list',
    },
  ],
});
