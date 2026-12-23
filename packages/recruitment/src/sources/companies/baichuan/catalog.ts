import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 源点计划与日常实习共用校园门户，按官方实习和正式职位性质分开。 */
const campus = 'https://cq6qe6bvfr6.jobs.feishu.cn/646926/position/list';

/** 百川智能招聘首页的校园与社会招聘分区。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 300,
  slug: 'baichuan',
  protocol: { kind: 'feishu', direction: 'functionCategory' },
  name: '百川智能',
  aliases: ['Baichuan AI'],
  industry: '人工智能',
  portals: [
    { sourceId: 1000, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 1001, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1002,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://cq6qe6bvfr6.jobs.feishu.cn/baichuanzhaopin/position/list',
    },
  ],
});
