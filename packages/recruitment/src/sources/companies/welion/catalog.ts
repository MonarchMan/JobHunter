import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 官网人才招聘共用一个职位列表；招聘性质由职位证据决定。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 245,
  slug: 'welion',
  name: '卫蓝',
  aliases: ['北京卫蓝新能源科技股份有限公司'],
  industry: '新能源',
  portals: [
    {
      supported: true,
      sourceId: 735,
      channel: 'social',
      recruitmentType: 'mixed',
      url: 'https://www.welion.tech/zh/jobs/',
    },
  ],
});
