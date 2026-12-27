import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

export const campusEntry = 'https://zglt.zhaopin.com/scjobs/index.html';

/** 集团校招专题独立发布职位，联通数科由自己的北森站负责。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 895,
  slug: 'unicom',
  name: '中国联通',
  aliases: ['中国联合网络通信集团有限公司', '中国联合网络通信有限公司', 'China Unicom'],
  industry: '通信',
  portals: [
    {
      sourceId: 8951,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: campusEntry,
    },
  ],
});
