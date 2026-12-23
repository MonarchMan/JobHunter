import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'eoptolink.zhiye.com';
const portalId = '297785df-6b51-44b5-9a09-5aabd17abade';

/** 新易盛的生产操作员在独立普工分区发布，社招同时查询该类别。 */
export const companySourceMember = defineBeisenCompany({
  id: 455,
  slug: 'eoptolink',
  direction: 'ClassificationOne',
  supportStatus: 'supported',
  name: '新易盛',
  industry: '通信',
  aliases: ['成都新易盛通信技术股份有限公司', 'Eoptolink'],
  sources: [
    { id: 1616, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    {
      id: 1617,
      channel: 'social',
      host,
      route: 'social',
      categories: ['1', '4'],
      portalId,
      detailRouteByCategory: { '4': '4' },
    },
  ],
});
