import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const social = 'https://app.mokahr.com/social-recruitment/jsfund/44123#/jobs';

/** 嘉实的日常实习有独立站点。社招站另有实习岗位，需按性质补齐。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 885,
  slug: 'jsfund',
  name: '嘉实基金',
  aliases: ['嘉实基金管理有限公司', 'Harvest Fund Management'],
  industry: '量化与证券',
  protocol: { kind: 'moka-jobs' },
  portals: [
    {
      sourceId: 8851,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: 'https://app.mokahr.com/campus-recruitment/jsfund/44330#/jobs',
    },
    {
      sourceId: 8852,
      supported: true,
      channel: 'intern',
      partition: 'social',
      recruitmentType: 'social',
      url: social,
    },
    {
      sourceId: 8853,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://app.mokahr.com/campus-recruitment/jsfund/43906#/jobs',
    },
    { sourceId: 8854, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
