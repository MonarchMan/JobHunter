import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 它石的校园入口按招聘性质区分实习和应届。 */
const campusUrl = 'https://tarsrobot.jobs.feishu.cn/021343/position/list';

/** 它石智航两个官方门户对应三个独立渠道。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 358,
  slug: 'tarsrobot',
  protocol: { kind: 'feishu' },
  name: '它石智航',
  aliases: ['TARS Robotics'],
  industry: '具身智能',
  portals: [
    {
      sourceId: 1219,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: campusUrl,
    },
    {
      sourceId: 1220,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: campusUrl,
    },
    {
      sourceId: 1221,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://tarsrobot.jobs.feishu.cn/index/position/list',
    },
  ],
});
