import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

/** 华友社招门户将模板 12 明确定义为蓝领招聘，和年薪制社招分别获取。 */
const site: DayeeCompany = {
  id: 222,
  slug: 'huayou',
  direction: 'postTypeCode',
  name: '华友钴业',
  industry: '新能源',
  aliases: ['浙江华友钴业股份有限公司'],
  partitions: [
    { id: 666, supported: true, channel: 'campus', type: 1, suite: 'SU6465f3d9bef57c0907f3bb58' },
    { id: 667, supported: true, channel: 'social', type: 2, suite: 'SU6454b39dbef57c46af0e7d3b' },
    {
      id: 668,
      supported: true,
      channel: 'social',
      suffix: 'blue-collar',
      type: 12,
      suite: 'SU6454b39dbef57c46af0e7d3b',
    },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
