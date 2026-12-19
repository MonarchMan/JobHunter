import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 湖南德赛的招聘入口核实结果，来源页按渠道呈现。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 287,
  slug: 'desay-hunan',
  // 高校简章的企业网申项目仍明确发布职位列表及空职位状态。
  protocol: { kind: 'xym', ctmId: '8063104' },
  name: '湖南德赛',
  links: {
    campus: {
      'campus-2027': {
        label: '2027 届校招网申',
        url: 'https://docs.qq.com/form/page/DUWFpZFRIbHFqWm9z',
        expiresAt: '2027-01-01T00:00:00+08:00',
      },
    },
  },
  aliases: ['湖南德赛电池有限公司'],
  industry: '新能源',
  portals: [
    {
      sourceId: 624,
      channel: 'campus',
      recruitmentType: 'campus',
      supported: true,
      url: 'https://xym.51job.com/wechat/vuectmjobs/#/search?id=54C2C383-A514-4319-BF68-6465801FB251',
    },
  ],
  unavailable: {
    intern: '未核实湖南德赛的独立实习职位列表。',
    social: '未核实可按湖南德赛招聘主体筛选的社招职位列表。',
  },
});
