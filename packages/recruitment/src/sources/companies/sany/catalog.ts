import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'sany.zhiye.com';
const portalId = '';

/** 三一集团主站覆盖校招专站的同一批编号，招聘类别与用工性质相互独立。 */
export const companySourceMember = defineBeisenCompany({
  id: 834,
  slug: 'sany',
  supportStatus: 'supported',
  name: '三一集团',
  aliases: ['SANY', '三一集团有限公司'],
  industry: '智能制造',
  direction: 'ClassificationOne',
  sources: [
    { id: 8341, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 8342, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 8343, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
