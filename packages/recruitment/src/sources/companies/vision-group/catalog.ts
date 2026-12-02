import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 雄韬 eHR 校招门户使用官网公布的 HTTP 地址与端口。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 268,
  slug: 'vision-group',
  name: '雄韬',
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
