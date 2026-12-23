import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

const suite = 'SU601ce262bef57c66a91d41fa';

/** 深圳农商银行的渠道仅包含对外校招、社招。 */
const site: DayeeCompany = {
  id: 562,
  slug: 'szrcb',
  direction: ['campus'],
  name: '深圳农商银行',
  industry: '银行',
  aliases: ['深圳农村商业银行股份有限公司', '深圳农村商业银行'],
  partitions: [
    { id: 2037, supported: true, channel: 'campus', type: 1, suite },
    { id: 2038, supported: true, channel: 'social', type: 2, suite },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
