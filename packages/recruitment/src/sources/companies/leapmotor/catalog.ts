import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const site = { host: 'leapmotor.zhiye.com', portalId: '325fe107-c882-4ea9-8b3a-1fa2268c80ef' };

/** 零跑青苗计划属实习，智驾专项属社招。用工形式不能改写独立的官网招聘项目。 */
export const companySourceMember = defineBeisenCompany({
  id: 816,
  slug: 'leapmotor',
  supportStatus: 'supported',
  name: '零跑汽车',
  aliases: ['零跑', 'Leapmotor', '浙江零跑科技股份有限公司'],
  industry: '智能汽车',
  direction: 'ClassificationOne',
  sources: [
    {
      ...site,
      id: 8161,
      channel: 'intern',
      route: 'intern',
      categories: ['3', '4'],
      detailRouteByCategory: { '4': '4' },
    },
    { ...site, id: 8162, channel: 'campus', route: 'campus', categories: ['2'] },
    {
      ...site,
      id: 8163,
      channel: 'social',
      route: 'social',
      categories: ['1', '5'],
      detailRouteByCategory: { '5': '5' },
    },
  ],
});
