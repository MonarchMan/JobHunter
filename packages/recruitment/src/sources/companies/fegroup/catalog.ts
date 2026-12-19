import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

const suite = 'SU641d034b2f9d246c37bb1704';
/** 远东控股集团公开招聘门户，列出全集团用人单位的三种招聘类别。 */
const site: DayeeCompany = {
  id: 282,
  slug: 'fegroup',
  direction: 'postTypeCode',
  name: '远东控股',
  industry: '新能源',
  aliases: ['远东控股集团有限公司'],
  partitions: [
    {
      id: 619,
      channel: 'intern',
      type: 12,
      suite,
      supported: true,
      summaryFamily: 'postTypeName',
    },
    { id: 620, channel: 'campus', type: 1, suite, supported: true },
    { id: 621, channel: 'social', type: 2, suite, supported: true },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
