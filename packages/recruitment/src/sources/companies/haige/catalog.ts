import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'haige.zhiye.com';
const portalId = '8c195ae4-3442-4ed5-91f5-2d8aa9c3d3cd';

/** 海格通信校招包含博士专项。类别 8 为内部实习转见习，不混入公开实习。 */
export const companySourceMember = defineBeisenCompany({
  id: 456,
  slug: 'haige',
  supportStatus: 'supported',
  name: '海格通信',
  industry: '通信',
  aliases: ['广州海格通信集团股份有限公司'],
  sources: [
    { id: 1618, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    {
      id: 1619,
      channel: 'campus',
      host,
      route: 'campus',
      categories: ['2', '5'],
      portalId,
      detailRouteByCategory: { '5': '5' },
    },
    { id: 1620, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
