import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

const suite = 'SU645b0d18bef57c0907e9fbc8';

/** 华夏银行统一招聘门户包含下属科技公司，详情沿用官网发布单位。 */
const site: DayeeCompany = {
  id: 555,
  slug: 'hxb',
  direction: ['social'],
  name: '华夏银行',
  industry: '银行',
  aliases: ['华夏银行股份有限公司'],
  partitions: [
    { id: 2016, supported: true, channel: 'campus', type: 1, suite },
    { id: 2017, supported: true, channel: 'social', type: 2, suite },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
