import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'ghbank.zhiye.com';
const portalId = '173a79a9-9bd0-4e5f-af1c-9bfd947cef25';

/** 广东华兴银行官网提供三个独立分区。 */
export const companySourceMember = defineBeisenCompany({
  id: 552,
  slug: 'ghbank',
  supportStatus: 'supported',
  name: '广东华兴银行',
  industry: '银行',
  aliases: ['广东华兴银行股份有限公司'],
  sources: [
    { id: 2006, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 2007, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 2008, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
