import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const site = { host: 'yusys.zhiye.com', portalId: 'd5601706-bf7f-4ae2-9a83-98cdf2c723d7' };

/** 宇信科技公开导航只发布社会招聘、校园招聘两个分区。 */
export const companySourceMember = defineBeisenCompany({
  id: 404,
  slug: 'yusys',
  name: '宇信科技',
  industry: '金融科技',
  supportStatus: 'supported',
  aliases: ['北京宇信科技集团股份有限公司', 'Yusys'],
  sources: [
    { ...site, id: 1411, channel: 'campus', route: 'campus', categories: ['2'] },
    { ...site, id: 1412, channel: 'social', route: 'social', categories: ['1'] },
  ],
});
