import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

/** ATL 门户含其他集团公司，三个列表均以官网组织 0/9 精确限定宁德新能源。 */
const site: DayeeCompany = {
  id: 220,
  slug: 'atl',
  direction: 'postTypeCode',
  name: '宁德新能源',
  industry: '新能源',
  aliases: ['宁德新能源科技有限公司', '宁德新能源（ATL-ND）'],
  employer: { orgCode: '0/9', name: '宁德新能源（ATL-ND）' },
  partitions: [
    {
      id: 660,
      supported: true,
      channel: 'intern',
      summaryFamily: 'postTypeName',
      type: 12,
      host: 'zhaopin.atlbattery.com',
      suite: 'SU5ff30f5b9b0d78e6f4283a0b',
    },
    {
      id: 661,
      supported: true,
      channel: 'campus',
      type: 1,
      host: 'zhaopin.atlbattery.com',
      suite: 'SU5ff30f5b9b0d78e6f4283a0b',
    },
    { id: 662, supported: true, channel: 'social', type: 2, suite: 'SU626b761ebef57c796a85418f' },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
