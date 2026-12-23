import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'guosen.zhiye.com';
const portalId = '3963cb99-c4b3-44c5-9c10-41dd2e28febb';

/** 国信证券以独立招聘分区区分同名的社招和校招理财顾问。 */
export const companySourceMember = defineBeisenCompany({
  id: 615,
  slug: 'guosen',
  direction: 'ClassificationOne',
  supportStatus: 'supported',
  name: '国信证券',
  industry: '量化与证券',
  aliases: ['国信证券股份有限公司'],
  sources: [
    { id: 2245, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 2246, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 2247, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
