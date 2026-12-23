import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://zeron.jobs.feishu.cn/campus/position/list';
const social = 'https://zeron.jobs.feishu.cn/social/position/list';

/** 零一汽车两个入口均发布实习岗位，社招未提供职类，校园分类混有实习身份。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 827,
  slug: 'zeron',
  name: '零一汽车',
  aliases: ['ZERON', '江苏零一汽车科技有限公司'],
  industry: '智能汽车',
  protocol: {
    kind: 'feishu',
    directionBySource: { 'zeron.intern': 'functionCategory', 'zeron.campus': 'functionCategory' },
  },
  portals: [
    { sourceId: 8271, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    {
      sourceId: 8272,
      supported: true,
      channel: 'intern',
      partition: 'social',
      recruitmentType: 'social',
      url: social,
    },
    { sourceId: 8273, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 8274, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
