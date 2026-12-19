import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 清陶的招聘入口核实结果，来源页按渠道呈现。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 283,
  slug: 'qingtao',
  // 校招二维码所指向的清陶校园网申项目，详情的投递项目需一致。
  protocol: { kind: 'xym', ctmId: '9584734' },
  name: '清陶',
  aliases: ['清陶（昆山）能源发展集团股份有限公司'],
  industry: '新能源',
  links: {
    social: {
      // 企业页需要人工访问验证；展示期限由项目设置，后续复核入口再延长。
      '51job-social': {
        label: '前程无忧社招职位',
        url: 'https://jobs.51job.com/all/coBWdUM184VW4CYAVlUD0.html',
        expiresAt: '2027-01-01T00:00:00+08:00',
      },
    },
  },
  portals: [
    {
      sourceId: 625,
      channel: 'campus',
      recruitmentType: 'campus',
      supported: true,
      url: 'https://xym.51job.com/wechat/vuectmjobs/#/search?id=0028DF36-950D-4BBB-A133-81A8AD129500',
    },
  ],
  unavailable: {
    intern: '未核实独立的实习职位列表。',
    social: '官网委托的前程无忧企业招聘页要求访问验证。',
  },
});
