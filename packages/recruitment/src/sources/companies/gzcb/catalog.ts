import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

const suite = 'SU65323a7d8ac1ca5869a66c80';

/** 广州银行的实习生分区独立发布总行、分支行实习职位。 */
const site: DayeeCompany = {
  id: 557,
  slug: 'gzcb',
  direction: 'postTypeCode',
  name: '广州银行',
  industry: '银行',
  aliases: ['广州银行股份有限公司'],
  partitions: [
    { id: 2021, supported: true, channel: 'intern', type: 12, suite },
    { id: 2022, supported: true, channel: 'campus', type: 1, suite },
    { id: 2023, supported: true, channel: 'social', type: 2, suite },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
