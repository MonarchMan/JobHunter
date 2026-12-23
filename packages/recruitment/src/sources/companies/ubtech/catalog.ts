import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

/** 优必选北森门户的三个栏目各有独立的列表和详情路由。 */
const portal = { host: 'ubtrobot.zhiye.com', portalId: '4f4d24cb-5973-40d0-9fde-27c6a0dd8570' };

/** 招聘性质取自栏目 BusinessType 及其职位 CategoryId。 */
export const companySourceMember = defineBeisenCompany({
  id: 351,
  slug: 'ubtech',
  direction: 'ClassificationOne',
  name: '优必选科技',
  industry: '具身智能',
  supportStatus: 'supported',
  aliases: ['UBTECH', '优必选', '深圳市优必选科技股份有限公司'],
  sources: [
    { ...portal, id: 1203, channel: 'intern', route: 'intern', categories: ['3'] },
    { ...portal, id: 1204, channel: 'campus', route: 'campus', categories: ['2'] },
    { ...portal, id: 1205, channel: 'social', route: 'social', categories: ['1'] },
  ],
});
