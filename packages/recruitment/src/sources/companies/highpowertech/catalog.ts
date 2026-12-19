import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

/** 豪鹏科技新校园招聘门户明确公开当年的校招职位。 */
export const companySourceMember = defineBeisenCompany({
  id: 207,
  slug: 'highpowertech',
  direction: 'ClassificationOne',
  supportStatus: 'supported',
  name: '豪鹏',
  industry: '新能源',
  aliases: ['深圳市豪鹏科技股份有限公司', '豪鹏科技'],
  sources: [
    {
      id: 615,
      channel: 'campus',
      host: 'highpowertech.zhiye.com',
      route: 'campus',
      categories: ['2'],
      portalId: '',
    },
  ],
});
