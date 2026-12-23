import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'bingchuan1.zhiye.com';
const portalId = 'beb6828e-7d61-4371-80be-ce29f61b613d';

/** 冰川网络只接入三个公开类别，4 类为内部招聘。 */
export const companySourceMember = defineBeisenCompany({
  id: 506,
  supportStatus: 'supported',
  slug: 'bingchuan',
  direction: ['campus', 'social'],
  name: '冰川网络',
  aliases: ['深圳冰川网络股份有限公司'],
  industry: '游戏',
  sources: [
    { id: 1815, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 1816, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 1817, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
