import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'xingheng.zhiye.com';
const portalId = 'b3e5aa5d-0115-46d1-b093-2496e820b5a2';

/** 星恒电源招聘门户公开的招聘分类与租户身份。 */
export const companySourceMember = defineBeisenCompany({
  id: 244,
  slug: 'xingheng',
  direction: ['campus', 'social'],
  supportStatus: 'supported',
  name: '星恒电源',
  industry: '新能源',
  aliases: ['星恒电源股份有限公司'],
  sources: [
    { id: 732, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 733, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 734, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
