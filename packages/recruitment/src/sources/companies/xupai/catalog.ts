import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 旭派自有招聘信息栏目，官网在同一栏目展开职位。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 248,
  slug: 'xupai',
  name: '旭派电池',
  aliases: ['旭派电源有限公司'],
  industry: '新能源',
  portals: [
    {
      supported: true,
      sourceId: 739,
      channel: 'social',
      recruitmentType: 'mixed',
      url: 'https://www.xupai.com/job/',
    },
  ],
});
