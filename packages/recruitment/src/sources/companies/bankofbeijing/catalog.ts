import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'bankofbeijing.zhiye.com';
const portalId = '8aa3fdcc-9ab7-429e-8c17-394565958efb';

/** 北京银行统一门户按公开分区读取总行、分行岗位，排除内部招聘。 */
export const companySourceMember = defineBeisenCompany({
  id: 550,
  slug: 'bankofbeijing',
  supportStatus: 'supported',
  name: '北京银行',
  industry: '银行',
  aliases: ['北京银行股份有限公司'],
  sources: [
    { id: 2001, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 2002, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
