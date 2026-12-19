import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 面壁智能的实习和应届生招聘均在校招官网。 */
const campus = 'https://modelbest.jobs.feishu.cn/campus/position/list';

/** 校招项目下的实习独立展示，不按项目名覆盖职位性质。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 302,
  slug: 'modelbest',
  protocol: { kind: 'feishu' },
  name: '面壁智能',
  aliases: ['ModelBest'],
  industry: '人工智能',
  portals: [
    { sourceId: 1006, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 1007, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1008,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://modelbest.jobs.feishu.cn/career/position/list',
    },
  ],
});
