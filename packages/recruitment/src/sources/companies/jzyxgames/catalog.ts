import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 极致游戏校园与社会招聘入口。校园站同时按应届、实习性质识别职位。 */
const campus = 'https://jzyxgames.jobs.feishu.cn/campus/position/list';

/** 官网校园分区明确提供实习，尚无正式职位时按实际记录计数。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 511,
  slug: 'jzyxgames',
  protocol: { kind: 'feishu' },
  name: '极致游戏',
  aliases: ['厦门极致互动网络技术股份有限公司'],
  industry: '游戏',
  portals: [
    { sourceId: 1827, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 1828, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1829,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://jzyxgames.jobs.feishu.cn/society/position/list',
    },
  ],
});
