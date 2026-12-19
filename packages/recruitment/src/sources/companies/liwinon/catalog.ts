import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

/** 惠州锂威有独立租户，与欣旺达集团门户分别同步。 */
export const companySourceMember = defineBeisenCompany({
  id: 202,
  slug: 'liwinon',
  supportStatus: 'supported',
  name: '锂威',
  industry: '新能源',
  aliases: ['惠州锂威新能源科技有限公司', '锂威能源'],
  sources: [
    {
      id: 605,
      channel: 'intern',
      host: 'liwinon.zhiye.com',
      route: 'intern',
      categories: ['3'],
      portalId: '',
    },
    {
      id: 606,
      channel: 'campus',
      host: 'liwinon.zhiye.com',
      route: 'campus',
      categories: ['2'],
      portalId: '',
    },
    {
      id: 607,
      channel: 'social',
      host: 'liwinon.zhiye.com',
      route: 'social',
      categories: ['1'],
      portalId: '',
    },
  ],
});
