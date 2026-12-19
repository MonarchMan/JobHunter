import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 千寻智能校园门户同时发布 201 正式和 202 实习职位，通过渠道视图按性质分流。 */
const campusUrl = 'https://nwd4iy9rd2s.jobs.feishu.cn/campusofSpiritAI/position/list';

/** 实习用户可以单独启用官网实习记录，校园和社会门户各保留官方链接。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 353,
  slug: 'spiritai',
  // 共用校园入口时不按门户回退，缺少招聘性质的记录不能归入两个渠道。
  protocol: { kind: 'feishu' },
  name: '千寻智能',
  aliases: ['Spirit AI', '千寻智能（杭州）科技有限公司'],
  industry: '具身智能',
  portals: [
    {
      sourceId: 1207,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: campusUrl,
    },
    {
      sourceId: 1208,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: campusUrl,
    },
    {
      sourceId: 1209,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://nwd4iy9rd2s.jobs.feishu.cn/index/position/list',
    },
  ],
});
