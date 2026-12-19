import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 傅利叶同一门户的实习和校园招聘共用职位列表。 */
const campusUrl = 'https://app.mokahr.com/campus-recruitment/fftai/147078/#/jobs';

/** 傅利叶集团招聘站，社招通过校园主页的官方跳转核实。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 362,
  slug: 'fourier',
  protocol: { kind: 'moka-card' },
  name: '傅利叶集团',
  aliases: ['傅利叶智能', 'Fourier'],
  industry: '具身智能',
  portals: [
    {
      sourceId: 1227,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: campusUrl,
    },
    {
      sourceId: 1228,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: campusUrl,
    },
    {
      sourceId: 1229,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://app.mokahr.com/social-recruitment/fftai/126181/#/jobs',
    },
  ],
});
