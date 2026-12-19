import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'foundersc.zhiye.com';
const portalId = '71061bfa-7d26-4ed9-9664-cdea73f02b1d';

/** 方正证券门户提供三种招聘入口，实习和校招允许返回有效空列表。 */
export const companySourceMember = defineBeisenCompany({
  id: 613,
  slug: 'foundersc',
  supportStatus: 'supported',
  name: '方正证券',
  industry: '量化与证券',
  aliases: ['方正证券股份有限公司'],
  sources: [
    { id: 2239, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 2240, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 2241, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
