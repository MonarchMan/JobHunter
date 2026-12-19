import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://ponyai.jobs.feishu.cn/ponycampus/position/list';
const social = 'https://ponyai.jobs.feishu.cn/ponyai/position/list';

/** 小马智行的实习与应届生使用同一校园门户，分流依据来自招聘性质。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 811,
  slug: 'ponyai',
  name: '小马智行',
  industry: '智能汽车',
  aliases: ['Pony.ai', '广州小马智行科技有限公司', '北京小马智行科技有限公司'],
  protocol: { kind: 'feishu' },
  portals: [
    { sourceId: 8111, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 8112, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 8113, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
