import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

/** 亿纬锂能将模板 13 标记为员工招聘，与校园和常规社招使用独立职位集合。 */
const site: DayeeCompany = {
  id: 225,
  slug: 'eve',
  direction: 'postTypeCode',
  name: '亿纬锂能',
  industry: '新能源',
  links: {
    intern: {
      'intern-jobs': {
        label: '实习岗位网申',
        url: 'https://wecruit.hotjob.cn/SU630487ca0dcad45aa7768a79/pb/social.html?postName=实习',
        expiresAt: '2027-01-01T00:00:00+08:00',
      },
    },
  },
  aliases: ['惠州亿纬锂能股份有限公司', 'EVE'],
  partitions: [
    { id: 674, supported: true, channel: 'campus', type: 1, suite: 'SU630487ca0dcad45aa7768a79' },
    { id: 675, supported: true, channel: 'social', type: 2, suite: 'SU630487ca0dcad45aa7768a79' },
    {
      id: 676,
      supported: true,
      channel: 'social',
      suffix: 'staff',
      type: 13,
      suite: 'SU630487ca0dcad45aa7768a79',
    },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
