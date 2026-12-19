import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://app.mokahr.com/campus-recruitment/eastmoney/92400/#/jobs';

/** 东方财富校园站同时刊登实习和正式校招，性质取自卡片标题栏。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 400,
  slug: 'eastmoney',
  protocol: { kind: 'moka-card' },
  name: '东方财富',
  aliases: ['东方财富信息股份有限公司', 'East Money'],
  industry: '金融科技',
  portals: [
    { sourceId: 1400, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 1401, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1402,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://app.mokahr.com/social-recruitment/eastmoney/57970/#/jobs',
    },
  ],
});
