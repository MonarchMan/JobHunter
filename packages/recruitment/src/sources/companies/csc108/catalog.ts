import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'csc108.zhiye.com';
const portalId = 'f1f86fea-3b92-4111-b411-f3992e681f6b';

/** 中信建投只同步正式校招、社招。实习鉴定报告和人才库报名均没有具体实习岗位。 */
export const companySourceMember = defineBeisenCompany({
  id: 610,
  slug: 'csc108',
  direction: ['social'],
  supportStatus: 'supported',
  name: '中信建投证券',
  industry: '量化与证券',
  aliases: ['中信建投证券股份有限公司', '中信建投'],
  sources: [
    { id: 2231, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 2232, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
