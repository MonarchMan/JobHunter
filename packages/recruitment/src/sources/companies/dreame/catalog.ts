import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const site = {
  host: 'dreame.zhiye.com',
  portalId: '6737d87f-a9a5-4739-936a-d47eb82f90d8',
  separateInterns: true,
  pageSize: 100,
} as const;

/** 追觅的两个栏目都发布实习。按官网用工形式分流，不能把品牌及工作地当作职位类别。 */
export const companySourceMember = defineBeisenCompany({
  id: 817,
  slug: 'dreame',
  supportStatus: 'supported',
  name: '追觅科技',
  aliases: ['追觅', 'Dreame', '追觅科技（苏州）有限公司'],
  industry: '智能制造',
  sources: [
    {
      ...site,
      id: 8171,
      channel: 'intern',
      route: 'campus',
      entryPath: '/jobs',
      categories: ['1', '2'],
      detailRouteByCategory: { '1': 'social' },
    },
    { ...site, id: 8172, channel: 'campus', route: 'campus', categories: ['2'] },
    { ...site, id: 8173, channel: 'social', route: 'social', categories: ['1'] },
  ],
});
