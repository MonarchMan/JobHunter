import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://app.mokahr.com/campus-recruitment/jingweihengrun/';
const social = 'https://app.mokahr.com/social-recruitment/jingweihengrun/';

/** 经纬恒润专项门户与主站共用职位编号，各逻辑渠道按官网 UUID 合并后发布。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 828,
  slug: 'hirain',
  name: '经纬恒润',
  aliases: ['HiRain', '北京经纬恒润科技股份有限公司'],
  industry: '智能汽车',
  portals: [
    {
      sourceId: 8281,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: `${campus}168293#/jobs`,
    },
    {
      sourceId: 8282,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: `${campus}168294#/jobs`,
    },
    {
      sourceId: 8283,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: `${social}171979#/jobs`,
    },
  ],
});
