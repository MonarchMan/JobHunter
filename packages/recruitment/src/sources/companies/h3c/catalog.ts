import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'h3c.zhiye.com';
const portalId = 'bc1d43dd-a715-4c9e-a63b-778dd63da6e0';

/** 新华三的校园大使与普通校招共同同步，保留各自的详情路由。 */
export const companySourceMember = defineBeisenCompany({
  id: 450,
  slug: 'h3c',
  direction: ['campus', 'social'],
  supportStatus: 'supported',
  name: '新华三',
  industry: '通信',
  aliases: ['新华三集团', 'H3C'],
  sources: [
    { id: 1600, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    {
      id: 1601,
      channel: 'campus',
      host,
      route: 'campus',
      categories: ['2', '4'],
      portalId,
      detailRouteByCategory: { '4': '4' },
    },
    { id: 1602, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
