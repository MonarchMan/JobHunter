import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const social = 'https://shengshu.jobs.feishu.cn/index/position/list';

/** 生数科技社招官网包含实习，校招门户由社招导航直接指向。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 312,
  slug: 'shengshu',
  protocol: { kind: 'feishu' },
  name: '生数科技',
  aliases: ['ShengShu', 'Vidu'],
  industry: '人工智能',
  portals: [
    { sourceId: 1037, supported: true, channel: 'intern', recruitmentType: 'social', url: social },
    {
      sourceId: 1038,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://shengshu.jobs.feishu.cn/692892/position/list',
    },
    { sourceId: 1039, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
