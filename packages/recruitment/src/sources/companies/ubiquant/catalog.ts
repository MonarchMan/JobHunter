import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://app.mokahr.com/campus-recruitment/ubiquantrecruit/37031#/jobs';

/** 九坤列表不展示职能，需综合详情的「实习招聘」职能和明确的实习生职称。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 863,
  slug: 'ubiquant',
  name: '九坤投资',
  industry: '量化与证券',
  aliases: ['九坤投资（北京）有限公司', 'Ubiquant'],
  protocol: { kind: 'moka-jobs' },
  portals: [
    { sourceId: 8631, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 8632, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
  ],
});
