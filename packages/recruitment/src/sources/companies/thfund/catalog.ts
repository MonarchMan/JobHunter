import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://app.mokahr.com/campus-recruitment/thfund/46219#/jobs';
const social = 'https://app.mokahr.com/social-recruitment/thfund/46218#/jobs';

/** 天弘校园站和社会站均有具名实习岗位，按官方职位身份聚合两处实习。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 866,
  slug: 'thfund',
  name: '天弘基金',
  industry: '量化与证券',
  aliases: ['天弘基金管理有限公司', 'Tianhong Asset Management'],
  protocol: { kind: 'moka-jobs' },
  portals: [
    { sourceId: 8661, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    {
      sourceId: 8662,
      supported: true,
      channel: 'intern',
      partition: 'social',
      recruitmentType: 'social',
      url: social,
    },
    { sourceId: 8663, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 8664, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
