import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://mammotion.jobs.feishu.cn/campus_recruitment/position/list';
const social = 'https://mammotion.jobs.feishu.cn/social_recruitment/position/list';

/** 库犸校园站返回招聘性质。社招站隐藏该字段，须以官方招聘性质筛选和完整集合核验分流。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 821,
  slug: 'mammotion',
  name: '库犸科技',
  aliases: ['Mammotion', '深圳库犸科技有限公司', '深圳库犸创新科技集团有限公司'],
  industry: '智能制造',
  protocol: {
    kind: 'feishu',
    direction: 'functionCategory',
    recruitment: {
      'mammotion.intern.social': { selected: '301', other: '101' },
      'mammotion.social': { selected: '101', other: '301' },
    },
  },
  portals: [
    { sourceId: 8211, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    {
      sourceId: 8212,
      supported: true,
      channel: 'intern',
      partition: 'social',
      recruitmentType: 'social',
      url: social,
    },
    { sourceId: 8213, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 8214, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
