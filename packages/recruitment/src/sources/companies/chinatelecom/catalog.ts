import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

export const campus = 'https://wejob.chinatelecom.com.cn/wt/TELE/web/index#/';
export const intern = campus + 'internRecruitment';

/** 电信官网公开校招和实习两个入口，分公司与研究院按官方招聘单位展示。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 894,
  slug: 'chinatelecom',
  name: '中国电信',
  aliases: ['中国电信集团有限公司', '中国电信股份有限公司', 'China Telecom'],
  industry: '通信',
  portals: [
    { sourceId: 8941, supported: true, channel: 'intern', recruitmentType: 'campus', url: intern },
    { sourceId: 8942, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
  ],
});
