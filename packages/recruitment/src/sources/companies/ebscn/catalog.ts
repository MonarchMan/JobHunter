import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'ebscn.zhiye.com';
const portalId = '8d1ee921-021a-4121-ac00-09ed5a87d9f7';

/** 光大证券官网导航提供独立的校园招聘和社会招聘。 */
export const companySourceMember = defineBeisenCompany({
  id: 614,
  slug: 'ebscn',
  supportStatus: 'supported',
  name: '光大证券',
  industry: '量化与证券',
  aliases: ['光大证券股份有限公司'],
  sources: [
    { id: 2243, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 2244, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
