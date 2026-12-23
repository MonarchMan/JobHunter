import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const social = 'https://01ai.jobs.feishu.cn/index/position/list';

/** 零一万物官网同一列表展示实习与社招全职两类，未核实校招正式分区。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 306,
  slug: 'lingyi',
  protocol: { kind: 'feishu', direction: 'category' },
  name: '零一万物',
  aliases: ['01.AI'],
  industry: '人工智能',
  portals: [
    { sourceId: 1020, supported: true, channel: 'intern', recruitmentType: 'social', url: social },
    { sourceId: 1021, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
