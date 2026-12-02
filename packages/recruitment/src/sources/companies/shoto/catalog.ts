import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 双登自营热招按地区列出，官网未在混合列表区分招聘类型。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 266,
  slug: 'shoto',
  name: '双登',
  aliases: ['双登集团股份有限公司'],
  industry: '新能源',
  portals: [
    {
      sourceId: 812,
      supported: true,
      channel: 'social',
      recruitmentType: 'mixed',
      url: 'https://www.shuangdeng.com.cn/list-32.html',
    },
  ],
});
