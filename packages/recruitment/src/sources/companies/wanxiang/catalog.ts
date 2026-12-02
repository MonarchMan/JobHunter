import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 集团在聘页与集团委托的社招项目使用不同的职位编号和职位集合。 */
export const groupEntry = 'https://www.wanxiang.com.cn/index.php/join';
export const projectEntry = 'https://campus.51job.com/wxsz/job.html';

/** 万向官网导航确认的独立招聘门户。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 262,
  slug: 'wanxiang',
  name: '万向',
  aliases: ['万向集团公司'],
  industry: '新能源',
  portals: [
    {
      sourceId: 803,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://app.mokahr.com/campus-recruitment/wanxiang/144360#/jobs',
    },
    {
      sourceId: 626,
      channel: 'social',
      recruitmentType: 'mixed',
      url: groupEntry,
      supported: true,
    },
    {
      sourceId: 627,
      channel: 'social',
      partition: 'project',
      recruitmentType: 'social',
      url: projectEntry,
      supported: true,
    },
  ],
});
