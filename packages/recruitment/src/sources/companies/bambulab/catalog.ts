import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://bambulab.jobs.feishu.cn/campus/position/list';
const social = 'https://bambulab.jobs.feishu.cn/experienced/position/list';

/** 拓竹两站均发布实习且均返回 job_function，海外站未提供职位性质且大多与社招重复。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 818,
  slug: 'bambulab',
  name: '拓竹科技',
  aliases: ['拓竹', 'Bambu Lab', '深圳拓竹科技有限公司'],
  industry: '智能制造',
  protocol: { kind: 'feishu', direction: 'functionCategory' },
  portals: [
    { sourceId: 8181, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    {
      sourceId: 8182,
      supported: true,
      channel: 'intern',
      partition: 'social',
      recruitmentType: 'social',
      url: social,
    },
    { sourceId: 8183, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 8184, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
