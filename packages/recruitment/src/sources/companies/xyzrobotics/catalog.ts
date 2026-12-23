import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 官网沿用 2026 路径，发布了 2027 届岗位，路径不表示毕业年份。 */
const campusUrl = 'https://xyzrobotics.jobs.feishu.cn/2026/position/list';

/** 星猿哲的实习与校招共用入口，以飞书招聘性质分流。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 356,
  slug: 'xyzrobotics',
  protocol: {
    kind: 'feishu',
    directionBySource: { 'xyzrobotics.intern': 'category', 'xyzrobotics.campus': 'category' },
  },
  name: '星猿哲科技',
  aliases: ['XYZ Robotics'],
  industry: '具身智能',
  portals: [
    {
      sourceId: 1213,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: campusUrl,
    },
    {
      sourceId: 1214,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: campusUrl,
    },
    {
      sourceId: 1215,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://xyzrobotics.jobs.feishu.cn/recruitment/position/list',
    },
  ],
});
