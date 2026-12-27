import { createDayeeCompanyMember } from '../../catalog/definitions/dayee.js';

const site = { host: 'join.unionpay.com', suite: 'SU6551ec6e4c45f74c9a423549' };

/** 银联主站三类公开职位使用同一套件，子公司公示与博士后公告均无独立的职位列表。 */
export const companySourceMember = createDayeeCompanyMember({
  id: 882,
  slug: 'unionpay',
  name: '中国银联',
  aliases: ['中国银联股份有限公司', 'China UnionPay'],
  industry: '金融科技',
  partitions: [
    { ...site, id: 8821, supported: true, channel: 'intern', type: 12 },
    { ...site, id: 8822, supported: true, channel: 'campus', type: 1 },
    { ...site, id: 8823, supported: true, channel: 'social', type: 2 },
  ],
});
