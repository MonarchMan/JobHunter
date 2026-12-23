import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

const suite = 'SU621d903fbef57c221e5ca37f';

/** 此专营机构的门户仅代表中信银行信用卡中心。 */
const site: DayeeCompany = {
  id: 556,
  slug: 'citiccard',
  direction: ['social'],
  name: '中信银行信用卡中心',
  industry: '银行',
  aliases: ['中信卡中心', '中信银行股份有限公司信用卡中心'],
  partitions: [
    { id: 2019, supported: true, channel: 'campus', type: 1, suite },
    { id: 2020, supported: true, channel: 'social', type: 2, suite },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
