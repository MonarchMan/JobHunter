import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'svolt.zhiye.com';
const portalId = '3590cd97-f20e-41df-91fb-aafbc151a6c5';

/** 蜂巢能源招聘门户公开的招聘分类与租户身份。 */
export const companySourceMember = defineBeisenCompany({
  id: 242,
  slug: 'svolt',
  direction: 'ClassificationOne',
  supportStatus: 'supported',
  name: '蜂巢能源',
  industry: '新能源',
  aliases: ['蜂巢能源科技股份有限公司'],
  sources: [
    {
      id: 727,
      channel: 'campus',
      host,
      route: 'campus',
      categories: ['2', '4'],
      portalId,
      detailRouteByCategory: { '4': '4' },
    },
    { id: 728, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
