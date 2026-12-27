import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://app.mokahr.com/campus-recruitment/futu5/141186#/jobs';
const social = 'https://app.mokahr.com/social-recruitment/futu5/141927#/jobs';

/** 富途校招站与社招站各有实习职位，校招站须由详情确认用工性质。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 861,
  slug: 'futu',
  name: '富途',
  industry: '金融科技',
  aliases: ['富途集团', '富途控股', '深圳市富途网络科技有限公司', 'Futu Holdings'],
  protocol: { kind: 'moka-jobs' },
  portals: [
    { sourceId: 8611, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    {
      sourceId: 8612,
      supported: true,
      channel: 'intern',
      partition: 'social',
      recruitmentType: 'social',
      url: social,
    },
    { sourceId: 8613, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 8614, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
