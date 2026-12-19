import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

// 官网三个栏目均传空 PortalId。职类只标注部分职位，不以它限制请求。
const site = { host: 'bsthr.zhiye.com', portalId: '' };

/** 黑芝麻智能使用北森的招聘类别区分实习、应届与社会招聘。 */
export const companySourceMember = defineBeisenCompany({
  id: 825,
  slug: 'blacksesame',
  name: '黑芝麻智能',
  supportStatus: 'supported',
  industry: '智能汽车',
  aliases: ['Black Sesame Technologies', '黑芝麻智能科技有限公司'],
  sources: [
    { ...site, id: 8251, channel: 'intern', route: 'intern', categories: ['3'] },
    { ...site, id: 8252, channel: 'campus', route: 'campus', categories: ['2'] },
    { ...site, id: 8253, channel: 'social', route: 'social', categories: ['1'] },
  ],
});
