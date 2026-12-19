import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 星动纪元目前仅核实独立的社招官网。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 352,
  slug: 'robotera',
  protocol: { kind: 'feishu' },
  name: '星动纪元',
  aliases: ['Robot Era', '北京星动纪元科技有限公司'],
  industry: '具身智能',
  portals: [
    {
      sourceId: 1206,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://k0fqxcszc9.jobs.feishu.cn/index/position/list',
    },
  ],
});
