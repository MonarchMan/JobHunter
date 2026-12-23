import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

// 力神聚元在高校发布的官方投递链接进入「力神电池招聘官网」，两栏均使用同一套件。
const suite = 'SU69a4f2ba8e515379dc0034e8';
/** 力神招聘门户将岗位发布单位标为力神电池，招聘主体按实际返回的部门保留。 */
const site: DayeeCompany = {
  id: 208,
  slug: 'lishen',
  direction: ['social'],
  name: '力神',
  industry: '新能源',
  aliases: ['天津力神电池股份有限公司', '力神电池'],
  partitions: [
    { id: 617, channel: 'campus', type: 1, suite, supported: true },
    { id: 618, channel: 'social', type: 2, suite, supported: true },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
