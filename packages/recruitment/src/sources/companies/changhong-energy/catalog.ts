import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

const host = 'zhaopin.changhong.com';
const suite = 'SU6886eae30287e94ac767de53';
/** 长虹集团官方「所属机构」筛选下的新能源公司节点包含其控股子公司的招聘岗位。 */
const site: DayeeCompany = {
  id: 281,
  slug: 'changhong-energy',
  direction: 'postTypeCode',
  name: '长虹能源',
  industry: '新能源',
  aliases: ['四川长虹新能源科技股份有限公司'],
  employer: {
    orgCode: '0/100201/102956/103208',
    name: '四川长虹新能源科技股份有限公司',
    includeDescendants: true,
  },
  partitions: [
    { id: 622, channel: 'campus', type: 1, host, suite, supported: true },
    { id: 623, channel: 'social', type: 2, host, suite, supported: true },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
