import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

const suite = 'SU64f9783c1eb8051fabaf3fbc';

/** 郑州银行门户的校招与社招独立于内部推荐。 */
const site: DayeeCompany = {
  id: 561,
  slug: 'zzbank',
  direction: ['social'],
  name: '郑州银行',
  industry: '银行',
  aliases: ['郑州银行股份有限公司'],
  partitions: [
    { id: 2034, supported: true, channel: 'campus', type: 1, suite },
    { id: 2035, supported: true, channel: 'social', type: 2, suite },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
