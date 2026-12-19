import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

const suite = 'SU6520caa31c240e3d681f5c42';

/** 柳州银行在校园招聘发布博士后职位，社会招聘使用独立分区。 */
export const site: DayeeCompany = {
  id: 560,
  slug: 'bolz',
  name: '柳州银行',
  industry: '银行',
  aliases: ['柳州银行股份有限公司'],
  partitions: [
    { id: 2031, supported: true, channel: 'campus', type: 1, suite },
    { id: 2032, supported: true, channel: 'social', type: 2, suite },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
