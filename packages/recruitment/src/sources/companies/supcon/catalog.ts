import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campusUrl = 'https://app.mokahr.com/campus-recruitment/supcon/172631/#/jobs';

/** 中控技术的默认校园入口按用工性质分流，避免重复采集仍可访问的旧招聘站。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 831,
  slug: 'supcon',
  protocol: { kind: 'moka-card' },
  name: '中控技术',
  aliases: ['SUPCON', '中控技术股份有限公司', '浙江中控技术股份有限公司'],
  industry: '智能制造',
  portals: [
    {
      sourceId: 8311,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: campusUrl,
    },
    {
      sourceId: 8312,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: campusUrl,
    },
    {
      sourceId: 8313,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://app.mokahr.com/social-recruitment/supcon/78261/#/jobs',
    },
  ],
});
