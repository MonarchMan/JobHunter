import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const social = 'https://app.mokahr.com/social-recruitment/gigadevice/100227#/jobs';

/** 兆易创新的日常实习发布在社会招聘门户，校园项目单独维护。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 856,
  slug: 'gigadevice',
  name: '兆易创新',
  aliases: ['GigaDevice', '兆易创新科技集团股份有限公司'],
  industry: '半导体',
  protocol: { kind: 'moka-jobs' },
  portals: [
    { sourceId: 8561, supported: true, channel: 'intern', recruitmentType: 'social', url: social },
    {
      sourceId: 8562,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://app.mokahr.com/campus-recruitment/gigadevice/92215#/jobs',
    },
    { sourceId: 8563, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
