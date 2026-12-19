import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 智元飞书官网提供独立的实习、正式校招和社招门户。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 350,
  slug: 'agibot',
  // 先按官方招聘类型分流，只有缺少类型的记录使用独立门户的分类。
  protocol: {
    kind: 'feishu',
    fallback: { intern: 'internship', campus: 'campus', social: 'social' },
  },
  name: '智元机器人',
  aliases: ['AGIBOT', '智元创新（上海）科技股份有限公司'],
  industry: '具身智能',
  portals: [
    {
      sourceId: 1200,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: 'https://agirobot.jobs.feishu.cn/internrecruitment/position/list',
    },
    {
      sourceId: 1201,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://agirobot.jobs.feishu.cn/campusrecruitment/position/list',
    },
    {
      sourceId: 1202,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://agirobot.jobs.feishu.cn/socialrecruitment/position/list',
    },
  ],
});
