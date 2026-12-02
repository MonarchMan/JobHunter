import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 超威集团官网校招与社招分区；职位详情在列表行内展开。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 246,
  slug: 'chilwee',
  name: '超威',
  aliases: ['超威集团', '超威电源集团有限公司'],
  industry: '新能源',
  portals: [
    {
      supported: true,
      sourceId: 736,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://www.chilwee.com/index/social?recruitNatureType=2',
    },
    {
      supported: true,
      sourceId: 737,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://www.chilwee.com/index/social?recruitNatureType=1',
    },
  ],
});
