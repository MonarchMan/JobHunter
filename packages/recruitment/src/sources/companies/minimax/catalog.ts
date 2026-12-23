import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://vrfi1sk8a0.jobs.feishu.cn/379481/position/list';
const social = 'https://vrfi1sk8a0.jobs.feishu.cn/index/position/list';

/** MiniMax 的实习分别投放在校招和社招门户，两个分区均须完整处理。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 303,
  slug: 'minimax',
  // 两个实习分区分别保留原门户的详情链接。
  protocol: {
    kind: 'feishu',
    directionBySource: { 'minimax.intern.social': 'category', 'minimax.social': 'category' },
  },
  name: 'MiniMax',
  aliases: ['稀宇科技'],
  industry: '人工智能',
  portals: [
    { sourceId: 1009, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1010,
      supported: true,
      channel: 'intern',
      partition: 'social',
      recruitmentType: 'social',
      url: social,
    },
    { sourceId: 1011, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 1012, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
