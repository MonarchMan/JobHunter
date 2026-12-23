import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'milesight.zhiye.com';
const portalId = 'cbda1ece-71a7-473d-99fd-1fab3ca1f967';

/** 星纵物联校招和社招使用同一租户的不同类别。 */
export const companySourceMember = defineBeisenCompany({
  id: 459,
  slug: 'milesight',
  direction: 'ClassificationOne',
  supportStatus: 'supported',
  name: '星纵物联',
  industry: '通信',
  aliases: ['厦门星纵物联', 'Milesight'],
  sources: [
    { id: 1628, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 1629, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
