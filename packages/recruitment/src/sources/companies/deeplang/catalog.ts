import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 深言官网双向导航的校园与社会招聘入口，仅确认校招正式与社招全职。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 313,
  slug: 'deeplang',
  protocol: { kind: 'feishu', directionBySource: { 'deeplang.social': 'functionCategory' } },
  name: '深言科技',
  aliases: ['深言', 'DeepLang'],
  industry: '人工智能',
  portals: [
    {
      sourceId: 1040,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://deeplang.jobs.feishu.cn/913608/position/list',
    },
    {
      sourceId: 1041,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://deeplang.jobs.feishu.cn/index/position/list',
    },
  ],
});
