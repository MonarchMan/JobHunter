import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 极氪在吉利社招门户有独立部门。集团校园站未列出该部门。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 824,
  slug: 'zeekr',
  name: '极氪',
  aliases: ['极氪科技集团', 'ZEEKR'],
  industry: '智能汽车',
  protocol: { kind: 'moka-card', employer: '极氪科技集团' },
  portals: [
    {
      sourceId: 8241,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://app.mokahr.com/social-recruitment/geely/102042/#/jobs?department%5B0%5D=1928800',
    },
  ],
});
