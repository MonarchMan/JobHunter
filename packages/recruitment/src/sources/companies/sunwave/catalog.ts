import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'sunwave.zhiye.com';
const portalId = '4674eb85-9120-4c79-b990-d2db0681a02c';

/** 三维通信部分校招标题含实习字样，保留官方发布分区。 */
export const companySourceMember = defineBeisenCompany({
  id: 452,
  slug: 'sunwave',
  supportStatus: 'supported',
  name: '三维通信',
  industry: '通信',
  aliases: ['三维通信股份有限公司', 'Sunwave'],
  sources: [
    { id: 1607, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 1608, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
