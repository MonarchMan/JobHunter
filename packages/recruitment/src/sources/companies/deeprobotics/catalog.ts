import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 云深处两个列表共用同一请求路径，校招、社招由官网表单 type 区分。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 363,
  slug: 'deeprobotics',
  name: '云深处科技',
  aliases: ['DEEP Robotics', '杭州云深处科技股份有限公司'],
  industry: '具身智能',
  portals: [
    {
      sourceId: 1230,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://www.deeprobotics.cn/recruit/campus.html',
    },
    {
      sourceId: 1231,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://www.deeprobotics.cn/recruit/society.html',
    },
  ],
});
