import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'tfcsz.zhiye.com';
const portalId = '9673d32c-6568-4227-b7f1-1de76e424887';

/** 天孚通信单列海外招聘，国内校招、社招分别使用类别 2、1。 */
export const companySourceMember = defineBeisenCompany({
  id: 453,
  slug: 'tfcsz',
  direction: 'ClassificationOne',
  supportStatus: 'supported',
  name: '天孚通信',
  industry: '通信',
  aliases: ['苏州天孚光通信股份有限公司'],
  sources: [
    { id: 1610, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 1611, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
