import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 集团招聘站「远景能源」栏目明确筛选部门 958964，再按官方职位性质拆分。 */
const campus =
  'https://envision-career.com/campus-recruitment/envisiongroup/43123/#/jobs?department%5B0%5D=958964';
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 227,
  slug: 'envision-energy',
  name: '远景能源',
  aliases: ['远景能源有限公司', 'Envision Energy'],
  industry: '新能源',
  portals: [
    {
      sourceId: 679,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: campus + '&commitment%5B0%5D=%E5%AE%9E%E4%B9%A0',
    },
    {
      sourceId: 680,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: campus + '&commitment%5B0%5D=%E5%85%A8%E8%81%8C',
    },
    {
      sourceId: 681,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://careers.envision-energy.com/en_US/careersmarketplace',
    },
  ],
});
