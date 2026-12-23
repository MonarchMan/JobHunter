import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'mintai.zhiye.com';
const portalId = 'b3f745d5-ba66-464a-b32d-ab4ff6ab127d';

/** 浙江民泰商业银行的内部招聘分区不纳入公开来源。 */
export const companySourceMember = defineBeisenCompany({
  id: 551,
  slug: 'mintai',
  direction: 'ClassificationOne',
  supportStatus: 'supported',
  name: '民泰银行',
  industry: '银行',
  aliases: ['浙江民泰商业银行股份有限公司', '浙江民泰商业银行'],
  sources: [
    { id: 2004, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 2005, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
