import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'calbjs.zhiye.com';
const portalId = '35823a61-8749-4b1c-bbc7-6dcf31cd8cbc';

/** 中创新航招聘门户公开的招聘分类与租户身份。 */
export const companySourceMember = defineBeisenCompany({
  id: 241,
  slug: 'calb',
  direction: ['campus', 'social'],
  supportStatus: 'supported',
  name: '中创新航',
  industry: '新能源',
  aliases: ['中创新航科技集团股份有限公司'],
  sources: [
    { id: 723, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 724, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    {
      id: 725,
      channel: 'social',
      host,
      route: 'social',
      categories: ['1', '4'],
      portalId,
      detailRouteByCategory: { '4': '4' },
    },
  ],
});
