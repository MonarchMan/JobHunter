import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const site = { host: 'csii.zhiye.com', portalId: '23d7f6ed-8a37-43a6-bb52-c998153c1f61' };

/** 科蓝软件仅根据官网已发布的栏目接入，空校招列表保留同步能力。 */
export const companySourceMember = defineBeisenCompany({
  id: 405,
  slug: 'csii',
  direction: ['social'],
  name: '科蓝软件',
  industry: '金融科技',
  supportStatus: 'supported',
  aliases: ['北京科蓝软件系统股份有限公司', 'CSII'],
  sources: [
    { ...site, id: 1413, channel: 'campus', route: 'campus', categories: ['2'] },
    { ...site, id: 1414, channel: 'social', route: 'social', categories: ['1'] },
  ],
});
