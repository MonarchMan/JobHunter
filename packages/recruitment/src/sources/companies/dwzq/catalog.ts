import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'dwzq.zhiye.com';
const portalId = '1cb05a39-704d-4d99-beb8-8b01c9010314';

/** 东吴证券仅使用常规校招和社招，独立博士后分区不混入常规校招。 */
export const companySourceMember = defineBeisenCompany({
  id: 611,
  slug: 'dwzq',
  supportStatus: 'supported',
  name: '东吴证券',
  industry: '量化与证券',
  aliases: ['东吴证券股份有限公司'],
  sources: [
    { id: 2234, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 2235, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
