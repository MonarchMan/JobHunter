import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 乐信科技公开社会招聘门户。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 413,
  slug: 'lexin',
  name: '乐信',
  aliases: ['乐信集团', 'LexinFintech'],
  industry: '金融科技',
  portals: [
    {
      sourceId: 1435,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://app.mokahr.com/social-recruitment/lexinfintech/143951/#/jobs',
    },
  ],
});
