import { createDayeeCompanyMember } from '../../catalog/definitions/dayee.js';

const main = 'SU6013d14e5d83dc11e4a8ae4d';
const campus = 'SU6419745cbef57c635fe10142';

/** 华泰证券集团有独立校招站。实习、社招使用集团主站，保留各子公司和部门。 */
export const companySourceMember = createDayeeCompanyMember({
  id: 865,
  slug: 'htsec',
  name: '华泰证券',
  aliases: ['华泰证券股份有限公司', 'HTSC'],
  industry: '量化与证券',
  partitions: [
    { id: 8651, supported: true, channel: 'intern', type: 12, suite: main },
    { id: 8652, supported: true, channel: 'campus', type: 1, suite: campus },
    { id: 8653, supported: true, channel: 'social', type: 2, suite: main },
  ],
});
