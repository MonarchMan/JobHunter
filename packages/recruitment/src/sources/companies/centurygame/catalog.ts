import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'centurygame.zhiye.com';
const portalId = '08d37ef3-c236-4d6a-a35f-d98cfde5ebc0';

/** 点点互动将 Elite Program+（校招）放在 4 类，详情使用对应的数字栏目。 */
export const companySourceMember = defineBeisenCompany({
  id: 505,
  supportStatus: 'supported',
  slug: 'centurygame',
  direction: 'ClassificationOne',
  name: '点点互动',
  aliases: ['Century Games'],
  industry: '游戏',
  sources: [
    { id: 1812, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    {
      id: 1813,
      channel: 'campus',
      host,
      route: 'campus',
      categories: ['2', '4'],
      portalId,
      detailRouteByCategory: { '4': '4' },
    },
    { id: 1814, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
