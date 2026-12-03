import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 古瑞瓦特空缺岗位列表在当前页直接展开职位，无独立校招或实习分区。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 247,
  slug: 'growatt',
  name: '古瑞瓦特',
  links: {
    campus: {
      'campus-2027': {
        label: '2027 届校招网申',
        url: 'https://www.feishu.cn/share/base/form/shrcnXJJd8IDiBcGejE9v4lVpjr',
        expiresAt: '2027-01-01T00:00:00+08:00',
      },
    },
  },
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
