import { createDayeeCompanyMember } from '../../catalog/definitions/dayee.js';

/** 荣耀招聘官网将应届生和博士生分别导向大易两个独立校招套件，不能只按招聘类型取其一。 */
const host = 'career.honor.com';

/** 官网按 postTypeCode 筛选职位类别，公司字段实际是业务部门，不设组织或城市限制。 */
export const companySourceMember = createDayeeCompanyMember({
  id: 801,
  slug: 'honor',
  name: '荣耀',
  aliases: ['HONOR', '荣耀终端股份有限公司', '荣耀终端有限公司'],
  industry: '互联网/科技',
  direction: 'postTypeCode',
  partitions: [
    {
      id: 8011,
      supported: true,
      channel: 'intern',
      type: 12,
      host,
      suite: 'SU61b9b9992f9d24431f5050a5',
    },
    {
      id: 8012,
      supported: true,
      channel: 'campus',
      type: 1,
      host,
      suite: 'SU60eea919bef57c1023f6fe78',
    },
    {
      id: 8013,
      supported: true,
      channel: 'campus',
      suffix: 'phd',
      type: 1,
      host,
      suite: 'SU60eea1aa0dcad47a7e1ce1ed',
    },
    {
      id: 8014,
      supported: true,
      channel: 'social',
      type: 2,
      host,
      suite: 'SU5ff669649b0d78e6f4296c9a',
    },
  ],
});
