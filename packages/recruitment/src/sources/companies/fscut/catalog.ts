import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'fscut.zhiye.com';
const portalId = '';

/** 柏楚官网按招聘类别分栏。博士精英计划指向已有职位总表，不再重复采集。 */
export const companySourceMember = defineBeisenCompany({
  id: 822,
  slug: 'fscut',
  direction: ['intern', 'social'],
  supportStatus: 'supported',
  name: '柏楚电子',
  aliases: ['FSCUT', '上海柏楚电子科技股份有限公司'],
  industry: '智能制造',
  sources: [
    { id: 8221, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 8222, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 8223, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
