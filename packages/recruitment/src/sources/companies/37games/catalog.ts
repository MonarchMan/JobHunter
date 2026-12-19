import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 官网同一网申页可勾选社招和实习生，未公示截止日，最晚展示至本招聘季结束。 */
const applications = {
  url: 'https://zhaopin.37.com/index.php?m=Home&c=recruit&a=recruit&recruit=1',
  expiresAt: '2027-07-01T00:00:00+08:00',
};

/** 三七互娱经核实的官方校园招聘专题。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 510,
  slug: '37games',
  // 按专题的全职性质与独立详情核对校园岗位。
  protocol: { kind: 'moka-card' },
  name: '三七互娱',
  aliases: ['37GAMES'],
  industry: '游戏',
  links: {
    intern: { 'intern-jobs': { ...applications, label: '实习生招聘网申' } },
    social: { 'social-jobs': { ...applications, label: '社会招聘网申' } },
  },
  unavailable: {
    intern: '官网与社招共用实习生网申入口。',
    social: '官网与实习生共用社会招聘网申入口。',
  },
  portals: [
    {
      sourceId: 1826,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://app.mokahr.com/campus-recruitment/37/58016/#/jobs',
    },
  ],
});
