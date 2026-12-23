import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'farasisenergy.zhiye.com';
const portalId = '57123ef5-2856-412b-9fac-074b2f64a389';

/** 孚能科技招聘门户公开的招聘分类与租户身份。 */
export const companySourceMember = defineBeisenCompany({
  id: 243,
  slug: 'farasis',
  supportStatus: 'supported',
  name: '孚能科技',
  industry: '新能源',
  aliases: ['孚能科技（赣州）股份有限公司'],
  sources: [
    { id: 729, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    {
      id: 730,
      channel: 'campus',
      host,
      route: 'campus',
      categories: ['2'],
      portalId,
      direction: 'Classification4',
    },
    { id: 731, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
