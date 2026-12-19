import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const site = { host: 'we.zyt.com', portalId: 'bc107655-81f9-4b13-b330-f0f13d5dcd5a' };

/** 卓驭官网按 BusinessType 分设实习、校招和社招栏目。 */
export const companySourceMember = defineBeisenCompany({
  id: 813,
  slug: 'zyt',
  name: '卓驭科技',
  supportStatus: 'supported',
  industry: '智能汽车',
  direction: 'ClassificationOne',
  aliases: ['卓驭', '深圳市卓驭科技有限公司', 'Zhuoyu'],
  sources: [
    { ...site, id: 8131, channel: 'intern', route: 'intern', categories: ['3'] },
    { ...site, id: 8132, channel: 'campus', route: 'campus', categories: ['2'] },
    { ...site, id: 8133, channel: 'social', route: 'social', categories: ['1'] },
  ],
});
