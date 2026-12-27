import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 中际旭创全球校园招聘和苏州旭创社会招聘共用飞书租户，各自保留官网详情路径。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 872,
  slug: 'innolight',
  name: '中际旭创',
  aliases: ['中际旭创股份有限公司', '苏州旭创科技有限公司', 'InnoLight'],
  industry: '通信',
  protocol: { kind: 'feishu' },
  portals: [
    {
      sourceId: 8721,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://zj-innolight.jobs.feishu.cn/300308/position/list',
    },
    {
      sourceId: 8722,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://zj-innolight.jobs.feishu.cn/index/position/list',
    },
  ],
});
