import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://kurogame.jobs.feishu.cn/campus/position/list';

/** 库洛校园站公开招聘项目名称，社招入口独立，不用职位标题推断性质。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 513,
  slug: 'kurogame',
  // 库洛不返回 recruit_type，校园站仅按明确核实的招聘项目分流，新增项目需再核实。
  protocol: {
    kind: 'feishu',
    direction: 'functionCategory',
    fallback: { social: 'social' },
    subjects: { 日常实习生招聘: 'internship', '2027届秋季校园招聘': 'campus' },
  },
  name: '库洛游戏',
  aliases: ['Kuro Games', '广州库洛科技有限公司'],
  industry: '游戏',
  portals: [
    { sourceId: 1834, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 1835, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1836,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://kurogame.jobs.feishu.cn/index/position/list',
    },
  ],
});
