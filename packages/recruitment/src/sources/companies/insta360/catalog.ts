import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://arashivision.jobs.feishu.cn/campus/position/list';
const social = 'https://arashivision.jobs.feishu.cn/social/position/list';

/** 影石两个门户均有实习。按 recruit_type 分流，列表未逐条提供职能编号，保留本地筛选。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 804,
  slug: 'insta360',
  name: '影石',
  aliases: ['Insta360', '影石创新', '影石创新科技股份有限公司'],
  industry: '智能制造',
  protocol: { kind: 'feishu' },
  portals: [
    { sourceId: 8041, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    {
      sourceId: 8042,
      supported: true,
      channel: 'intern',
      partition: 'social',
      recruitmentType: 'social',
      url: social,
    },
    { sourceId: 8043, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 8044, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
