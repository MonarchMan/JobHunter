import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 校园入口共用，按官网明确的招聘项目核对实习、应届类别。 */
const campus = 'https://x2-robot.jobs.feishu.cn/912130/position/list';

/** 自变量机器人校园与社会招聘分别来自飞书官网的不同入口。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 355,
  slug: 'x2robot',
  // 自变量校园站不返回 recruit_type，严格按官网项目分流，不以职位标题猜测。
  protocol: {
    kind: 'feishu',
    directionBySource: { 'x2robot.intern': 'category', 'x2robot.campus': 'category' },
    subjects: {
      实习生招聘: 'internship',
      暑期实习招聘: 'internship',
      '26届校园招聘': 'campus',
      '27届校园招聘': 'campus',
    },
  },
  name: '自变量机器人',
  aliases: ['X Square Robot', '自变量机器人科技（深圳）有限公司'],
  industry: '具身智能',
  portals: [
    { sourceId: 1232, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 1233, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1212,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://x2-robot.jobs.feishu.cn/index/position/list',
    },
  ],
});
