import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

const suite = 'SU62f471180dcad433c097a790';

/** 福建海峡银行的台青专项实习岗也按官方校园招聘分区采集。 */
const site: DayeeCompany = {
  id: 559,
  slug: 'fjhxbank',
  direction: ['social'],
  name: '福建海峡银行',
  industry: '银行',
  aliases: ['福建海峡银行股份有限公司'],
  partitions: [
    { id: 2028, supported: true, channel: 'campus', type: 1, suite },
    { id: 2029, supported: true, channel: 'social', type: 2, suite },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
