import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

/** 容百集团招聘门户公开的校招和社招分类。 */
export const companySourceMember = defineBeisenCompany({
  id: 203,
  slug: 'ronbay',
  direction: 'ClassificationOne',
  supportStatus: 'supported',
  name: '容百',
  industry: '新能源',
  aliases: ['宁波容百新能源科技股份有限公司', '容百集团'],
  sources: [
    {
      id: 608,
      channel: 'campus',
      host: 'ronbay.zhiye.com',
      route: 'campus',
      categories: ['2'],
      portalId: '',
    },
    {
      id: 609,
      channel: 'social',
      host: 'ronbay.zhiye.com',
      route: 'social',
      categories: ['1'],
      portalId: '',
    },
  ],
});
