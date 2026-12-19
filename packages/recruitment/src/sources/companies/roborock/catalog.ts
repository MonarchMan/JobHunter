import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'roborock.zhiye.com';
const portalId = '';

/** 石头科技三个北森栏目独立发布。职位类型可用 ClassificationOne，招聘类别不能当作岗位方向。 */
export const companySourceMember = defineBeisenCompany({
  id: 805,
  slug: 'roborock',
  supportStatus: 'supported',
  name: '石头科技',
  aliases: ['Roborock', '北京石头世纪科技股份有限公司'],
  industry: '智能制造',
  direction: 'ClassificationOne',
  sources: [
    { id: 8051, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 8052, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 8053, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
