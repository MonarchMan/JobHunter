import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 烽火通信的校园站卡片仅显示标题，使用官网职位记录中的地点和正文。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 874,
  slug: 'fiberhome',
  name: '烽火通信',
  aliases: ['烽火通信科技股份有限公司', 'FiberHome'],
  industry: '通信',
  protocol: { kind: 'moka-jobs' },
  portals: [
    {
      sourceId: 8741,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://app.mokahr.com/campus-recruitment/whfhtx/73922#/jobs',
    },
    {
      sourceId: 8742,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://app.mokahr.com/social-recruitment/whfhtx/73921#/jobs',
    },
  ],
});
