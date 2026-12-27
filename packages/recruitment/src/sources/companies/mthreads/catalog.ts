import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const site = { host: 'mthreads.zhiye.com', portalId: '34a02663-6691-4ea8-a700-ade1fc26f5c4' };

/** 摩尔线程实习与应届职位分栏，实习分区的全职出勤要求不改变招聘性质。 */
export const companySourceMember = defineBeisenCompany({
  id: 851,
  slug: 'mthreads',
  name: '摩尔线程',
  aliases: ['Moore Threads', '摩尔线程智能科技（北京）股份有限公司'],
  industry: '半导体',
  supportStatus: 'supported',
  direction: 'ClassificationOne',
  sources: [
    { ...site, id: 8511, channel: 'intern', route: 'intern', categories: ['3'] },
    { ...site, id: 8512, channel: 'campus', route: 'campus', categories: ['2'] },
    { ...site, id: 8513, channel: 'social', route: 'social', categories: ['1'] },
  ],
});
