import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

/** 珠海冠宇官网导航中的校园与社会招聘入口。 */
export const companySourceMember = defineBeisenCompany({
  id: 201,
  slug: 'cosmx',
  direction: 'ClassificationOne',
  supportStatus: 'supported',
  name: '珠海冠宇',
  industry: '新能源',
  links: {
    intern: {
      'manufacturing-intern-2026': {
        label: '智能生产制造技工实习网申',
        url: 'https://jy.hunau.edu.cn/detail/job?id=2161895',
        expiresAt: '2026-12-28T00:00:00+08:00',
      },
    },
  },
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
