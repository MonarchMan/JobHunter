import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'wooduan.zhiye.com';
const portalId = 'd7bca8bb-16ed-427b-be95-5f145121e9d9';

/** 无端科技首页只有校招和社招栏目，不将未公开的实习模板算作接入。 */
export const companySourceMember = defineBeisenCompany({
  id: 507,
  supportStatus: 'supported',
  slug: 'wooduan',
  direction: ['campus'],
  name: '无端科技',
  aliases: ['杭州无端科技股份有限公司'],
  industry: '游戏',
  sources: [
    { id: 1818, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 1819, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
