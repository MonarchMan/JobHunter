import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 格力钛的招聘入口核实结果，来源页按渠道呈现。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 288,
  slug: 'greelto',
  name: '格力钛',
  industry: '新能源',
  aliases: ['格力钛新能源股份有限公司'],
  portals: [
    {
      sourceId: 9002,
      channel: 'social',
      recruitmentType: 'social',
      supported: true,
      url: 'http://www.greelto.com/YLRecruitmentWeb/positionInfo.html?type=1',
    },
    {
      sourceId: 9003,
      channel: 'campus',
      recruitmentType: 'campus',
      supported: true,
      url: 'http://www.greelto.com/YLRecruitmentWeb/positionInfo.html?type=2',
    },
    {
      sourceId: 9004,
      channel: 'social',
      recruitmentType: 'social',
      partition: 'staff',
      supported: true,
      url: 'http://www.greelto.com/YLRecruitmentWeb/positionInfo.html?type=3',
    },
  ],
  unavailable: {
    intern: '官网未公布独立的实习职位栏目。',
  },
});
