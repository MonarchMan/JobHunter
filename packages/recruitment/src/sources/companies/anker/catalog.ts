import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://anker-in.jobs.feishu.cn/campushirecn/position/list';
const social = 'https://anker-in.jobs.feishu.cn/index/position/list';

/** 安克的实习分布在两个门户，按招聘性质分流。官网职类为跨行业大类，职能编号未随职位返回。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 819,
  slug: 'anker',
  name: '安克创新',
  aliases: ['Anker', 'Anker Innovations', '安克创新科技股份有限公司'],
  industry: '智能制造',
  protocol: {
    kind: 'feishu',
    directionBySource: { 'anker.intern': 'category', 'anker.campus': 'category' },
  },
  portals: [
    { sourceId: 8191, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    {
      sourceId: 8192,
      supported: true,
      channel: 'intern',
      partition: 'social',
      recruitmentType: 'social',
      url: social,
    },
    { sourceId: 8193, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 8194, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
