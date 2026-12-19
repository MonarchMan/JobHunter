import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 连连公开招聘使用银通租户。官方列表和详情都缺少工作地点，保留手工入口。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 411,
  slug: 'lianlian',
  name: '连连数字',
  aliases: ['连连支付', '连连数字科技股份有限公司'],
  industry: '金融科技',
  portals: [],
  unavailable: { social: '官网未公开工作地点，暂不自动同步。' },
  // 官网未注明截止日，本次核实后最多保留至 2027 年六月底。
  links: {
    social: {
      'public-list': {
        label: '社会招聘职位',
        url: 'https://app.mokahr.com/social-recruitment/yintong/45487/#/jobs',
        expiresAt: '2027-07-01T00:00:00+08:00',
      },
    },
  },
});
