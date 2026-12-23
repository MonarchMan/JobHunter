import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'yealink.zhiye.com';
const portalId = 'e8313b1b-77e1-4670-9b6b-6980c5d1b77b';

/** 亿联网络公开校招与社招，工作地点再由本地规则判断。 */
export const companySourceMember = defineBeisenCompany({
  id: 457,
  slug: 'yealink',
  direction: 'ClassificationOne',
  supportStatus: 'supported',
  name: '亿联网络',
  industry: '通信',
  aliases: ['厦门亿联网络技术股份有限公司', 'Yealink'],
  sources: [
    { id: 1622, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 1623, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
