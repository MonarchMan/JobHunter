import { createDayeeCompanyMember } from '../../catalog/definitions/dayee.js';

const suite = 'SU629dbc0c0dcad452299bc0f7';

/** 招商证券、资管等机构共用集团招聘入口，列表含组织编码，详情按同一编码核对。 */
export const companySourceMember = createDayeeCompanyMember({
  id: 886,
  slug: 'cmschina',
  name: '招商证券',
  aliases: ['招商证券股份有限公司', 'China Merchants Securities'],
  industry: '量化与证券',
  bodyLocation: true,
  partitions: [
    { id: 8861, supported: true, channel: 'intern', type: 12, suite },
    { id: 8862, supported: true, channel: 'campus', type: 1, suite },
    { id: 8863, supported: true, channel: 'social', type: 2, suite },
  ],
});
