import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

/** 珠海冠宇官网导航中的校园与社会招聘入口。 */
export const companySourceMember = defineBeisenCompany({
  id: 201,
  slug: 'cosmx',
  supportStatus: 'supported',
  name: '珠海冠宇',
  aliases: ['珠海冠宇电池股份有限公司'],
  sources: [
    {
      id: 603,
      channel: 'campus',
      host: 'cosmx.zhiye.com',
      route: 'campus',
      categories: ['2'],
      portalId: '',
    },
    {
      id: 604,
      channel: 'social',
      host: 'cosmx.zhiye.com',
      route: 'social',
      categories: ['1'],
      portalId: '',
    },
  ],
});
