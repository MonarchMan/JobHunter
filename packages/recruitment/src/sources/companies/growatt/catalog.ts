import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 古瑞瓦特空缺岗位列表在当前页直接展开职位，无独立校招或实习分区。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 247,
  slug: 'growatt',
  name: '古瑞瓦特',
  aliases: ['深圳古瑞瓦特新能源有限公司'],
  industry: '新能源',
  portals: [
    {
      supported: true,
      sourceId: 738,
      channel: 'social',
      recruitmentType: 'mixed',
      url: 'https://www.growatt.com/about/join-us?page=1',
    },
  ],
});
