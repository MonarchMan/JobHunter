import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'czcb.zhiye.com';
const portalId = '5f51e1df-d58c-49bc-8447-c8c80340cbe3';

/** 浙江稠州商业银行校招、社招均使用发布分区判定性质。 */
export const companySourceMember = defineBeisenCompany({
  id: 554,
  slug: 'czcb',
  direction: ['social'],
  supportStatus: 'supported',
  name: '稠州银行',
  industry: '银行',
  aliases: ['浙江稠州商业银行股份有限公司', '浙江稠州商业银行'],
  sources: [
    { id: 2013, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 2014, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
