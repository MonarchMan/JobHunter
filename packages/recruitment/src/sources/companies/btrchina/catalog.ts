import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

/** 贝特瑞集团招聘官网的校招与社招栏目。 */
export const companySourceMember = defineBeisenCompany({
  id: 204,
  slug: 'btrchina',
  direction: 'ClassificationOne',
  supportStatus: 'supported',
  name: '贝特瑞',
  industry: '新能源',
  aliases: ['贝特瑞新材料集团股份有限公司'],
  sources: [
    {
      id: 610,
      channel: 'campus',
      host: 'btrchina.zhiye.com',
      route: 'campus',
      categories: ['2'],
      portalId: '',
    },
    {
      id: 611,
      channel: 'social',
      host: 'btrchina.zhiye.com',
      route: 'social',
      categories: ['1'],
      portalId: '',
    },
  ],
});
