import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://dptechnology.jobs.feishu.cn/305722/position/list';
const social = 'https://dptechnology.jobs.feishu.cn/index/position/list';

/** 深势科技科研实习同时存在于社会招聘、校园招聘列表。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 304,
  slug: 'dptechnology',
  // 只启用公开分区，不使用内部推荐入口。
  protocol: {
    kind: 'feishu',
    directionBySource: { 'dptechnology.intern': 'category', 'dptechnology.campus': 'category' },
  },
  name: '深势科技',
  aliases: ['DP Technology'],
  industry: '人工智能',
  portals: [
    { sourceId: 1013, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1014,
      supported: true,
      channel: 'intern',
      partition: 'social',
      recruitmentType: 'social',
      url: social,
    },
    { sourceId: 1015, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 1016, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
