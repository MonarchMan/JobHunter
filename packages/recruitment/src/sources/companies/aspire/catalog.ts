import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'aspire.zhiye.com';
const portalId = '3de7292a-26be-4aaf-adbf-1b260c29e645';

/** 卓望招聘门户分别公开实习、校招和社招。 */
export const companySourceMember = defineBeisenCompany({
  id: 451,
  slug: 'aspire',
  supportStatus: 'supported',
  name: '卓望',
  industry: '通信',
  aliases: ['卓望公司', 'Aspire'],
  sources: [
    { id: 1603, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 1604, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 1605, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
