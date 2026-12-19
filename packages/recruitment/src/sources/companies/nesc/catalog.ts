import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'nesc.zhiye.com';
const portalId = '8bb8c950-7724-49ba-9cfc-d4603cc4a30b';

/** 东北证券三种招聘性质分别来自独立公开分区。 */
export const companySourceMember = defineBeisenCompany({
  id: 612,
  slug: 'nesc',
  supportStatus: 'supported',
  name: '东北证券',
  industry: '量化与证券',
  aliases: ['东北证券股份有限公司'],
  sources: [
    { id: 2236, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 2237, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 2238, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
