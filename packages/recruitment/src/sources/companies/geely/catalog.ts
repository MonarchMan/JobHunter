import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

// 集团校园站的部门筛选与职位性质分开。所属部门只在职位详情中展示。
const campus =
  'https://app.mokahr.com/campus-recruitment/geely/78436/#/jobs?department%5B0%5D=1912645';

/** 吉利汽车只收录所属部门为吉利汽车集团的职位，排除集团其余业务。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 823,
  slug: 'geely',
  name: '吉利汽车',
  aliases: ['吉利汽车集团', 'Geely Auto'],
  industry: '智能汽车',
  protocol: { kind: 'moka-card', employer: '吉利汽车集团' },
  portals: [
    { sourceId: 8231, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 8232, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 8233,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://app.mokahr.com/social-recruitment/geely/102042/#/jobs?department%5B0%5D=1912645',
    },
  ],
});
