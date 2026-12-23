import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

const suite = 'SU63ae8855bef57c0c2eb75e63';

/** 台州银行分别开设实习生招聘、校园招聘与社会招聘。 */
const site: DayeeCompany = {
  id: 558,
  slug: 'tzbank',
  direction: ['social'],
  name: '台州银行',
  industry: '银行',
  aliases: ['台州银行股份有限公司'],
  partitions: [
    { id: 2024, supported: true, channel: 'intern', type: 12, suite },
    { id: 2025, supported: true, channel: 'campus', type: 1, suite },
    { id: 2026, supported: true, channel: 'social', type: 2, suite },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
