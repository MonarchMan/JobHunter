import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

/** 社会及校园使用独立门户。博士与校园大使均有官网单列的分类和详情路由。 */
export const companySourceMember = defineBeisenCompany({
  id: 200,
  slug: 'sunwoda',
  supportStatus: 'supported',
  name: '欣旺达',
  industry: '新能源',
  aliases: ['欣旺达电子股份有限公司'],
  sources: [
    {
      id: 600,
      channel: 'intern',
      host: 'sunwodacampus.zhiye.com',
      route: 'intern',
      categories: ['3'],
      portalId: '',
    },
    {
      id: 601,
      direction: 'Classification4',
      channel: 'campus',
      host: 'sunwodacampus.zhiye.com',
      route: 'campus',
      categories: ['2', '1547436687', '1547436686'],
      portalId: '',
      detailRouteByCategory: { '1547436687': '1547436687', '1547436686': '1547436686' },
    },
    {
      id: 602,
      channel: 'social',
      host: 'sunwoda.zhiye.com',
      route: 'social',
      categories: ['1'],
      portalId: '',
      entryPath: '/custom/8217d74c-142b-805e-c27f-c17c043d728a',
    },
  ],
});
