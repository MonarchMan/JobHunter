import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const site = {
  host: 'fibocom.zhiye.com',
  portalId: '653d3c3b-66b4-4251-b8be-97653a0a755c',
} as const;
const mixed = { ...site, separateInterns: true, internRoleSuffix: true } as const;

/** 广和通社招也发布实习。官网全职实习岗位带有“实习生(J编号)”尾标，详情保留原栏目。 */
export const companySourceMember = defineBeisenCompany({
  id: 892,
  slug: 'fibocom',
  name: '广和通',
  aliases: ['深圳市广和通无线股份有限公司', 'Fibocom'],
  industry: '通信',
  supportStatus: 'supported',
  sources: [
    {
      ...mixed,
      id: 8921,
      channel: 'intern',
      route: 'intern',
      categories: ['1', '3'],
      detailRouteByCategory: { '1': 'social' },
    },
    { ...site, id: 8922, channel: 'campus', route: 'campus', categories: ['2'] },
    { ...mixed, id: 8923, channel: 'social', route: 'social', categories: ['1'] },
  ],
});
