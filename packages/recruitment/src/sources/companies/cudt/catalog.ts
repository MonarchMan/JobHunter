import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'cudt.zhiye.com';
const portalId = '3267a3c2-e734-4376-8c2e-483b471b91f8';

/** 联通数科自有招聘门户将高端人才单独发布，按分区 6 保留详情地址。 */
export const companySourceMember = defineBeisenCompany({
  id: 458,
  slug: 'cudt',
  direction: ['social'],
  supportStatus: 'supported',
  name: '联通数科',
  industry: '通信',
  aliases: ['联通数字科技有限公司'],
  sources: [
    { id: 1624, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 1625, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    {
      id: 1626,
      channel: 'social',
      host,
      route: 'social',
      categories: ['1', '6'],
      portalId,
      detailRouteByCategory: { '6': '6' },
    },
  ],
});
