import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

/** 固德威的公开导航提供校园和社会招聘两个职位列表。 */
const site: DayeeCompany = {
  id: 224,
  slug: 'goodwe',
  direction: 'postTypeCode',
  name: '固德威',
  industry: '新能源',
  links: {
    intern: {
      'intern-jobs': {
        label: '实习岗位网申',
        url: 'https://wecruit.hotjob.cn/SU630a3a0e2f9d2406b4f6c5f1/pb/social.html?postName=实习',
        expiresAt: '2027-01-01T00:00:00+08:00',
      },
    },
  },
  aliases: ['固德威技术股份有限公司', 'GoodWe'],
  partitions: [
    { id: 672, supported: true, channel: 'campus', type: 1, suite: 'SU630a3a0e2f9d2406b4f6c5f1' },
    { id: 673, supported: true, channel: 'social', type: 2, suite: 'SU630a3a0e2f9d2406b4f6c5f1' },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
