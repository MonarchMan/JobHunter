import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 雄韬 eHR 校招门户使用官网公布的 HTTP 地址与端口。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 268,
  slug: 'vision-group',
  name: '雄韬',
  links: {
    social: {
      'zhaopin-social': {
        label: '智联社招职位',
        url: 'https://www.zhaopin.com/companydetail/CZ284965010.htm',
        expiresAt: '2027-01-01T00:00:00+08:00',
      },
    },
    campus: {
      'campus-2027': {
        label: '2027 届校招公告',
        url: 'https://career.cuhk.edu.cn/job/view/id/470191',
        expiresAt: '2026-12-26T00:00:00+08:00',
      },
    },
  },
  industry: '新能源',
  aliases: ['深圳市雄韬电源科技股份有限公司'],
  portals: [
    {
      sourceId: 9001,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'http://ehr.vision-batt.com:5000/OHR/oem/campusRecruit/campusRecruit/campusPosition.html',
    },
  ],
  unavailable: {
    intern: '未核实独立官方实习入口。',
    social: '未核实独立官方社招入口。',
  },
});
