import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'mechmind.zhiye.com';
const portalId = '';

/** 梅卡曼德仅按北森招聘类别划分栏目，官网没有提供可用于方向筛选的职位类型。 */
export const companySourceMember = defineBeisenCompany({
  id: 832,
  slug: 'mechmind',
  supportStatus: 'supported',
  name: '梅卡曼德',
  aliases: ['Mech-Mind', '梅卡曼德机器人', '梅卡曼德（雄安）机器人科技股份有限公司'],
  industry: '智能制造',
  sources: [
    { id: 8321, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 8322, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 8323, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
