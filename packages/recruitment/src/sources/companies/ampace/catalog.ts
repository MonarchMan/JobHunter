import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

/** 新能安官网直接链接该租户的三个独立分区。 */
const site: DayeeCompany = {
  id: 221,
  slug: 'ampace',
  direction: ['campus', 'social'],
  name: '新能安',
  industry: '新能源',
  aliases: ['Ampace', '厦门新能安科技有限公司'],
  partitions: [
    {
      id: 663,
      supported: true,
      channel: 'intern',
      type: 12,
      suite: 'SU6619d98e1eb8053acd618afb',
      host: 'ampace.hotjob.cn',
    },
    {
      id: 664,
      supported: true,
      channel: 'campus',
      type: 1,
      suite: 'SU6619d98e1eb8053acd618afb',
      host: 'ampace.hotjob.cn',
    },
    {
      id: 665,
      supported: true,
      channel: 'social',
      type: 2,
      suite: 'SU6619d98e1eb8053acd618afb',
      host: 'ampace.hotjob.cn',
    },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
