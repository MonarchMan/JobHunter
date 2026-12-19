import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'efort.zhiye.com';
const portalId = '';

/** 埃夫特招聘迁至北森，研发等岗位方向来自职位类型，旧 Moka 入口已关停。 */
export const companySourceMember = defineBeisenCompany({
  id: 833,
  slug: 'efort',
  supportStatus: 'supported',
  name: '埃夫特',
  aliases: ['EFORT', '埃夫特智能机器人股份有限公司', '埃夫特智能装备股份有限公司'],
  industry: '智能制造',
  direction: 'ClassificationOne',
  sources: [
    { id: 8331, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 8332, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 8333, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
