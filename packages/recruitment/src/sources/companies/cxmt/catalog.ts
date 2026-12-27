import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const site = { host: 'cxmt.zhiye.com', portalId: '5543a2da-1c7f-42d6-b7d5-1312e28adcdf' };

/** 长鑫把热招单设为社招分区 5，合并读取时保留原分区详情地址。 */
export const companySourceMember = defineBeisenCompany({
  id: 853,
  slug: 'cxmt',
  name: '长鑫存储',
  aliases: ['CXMT', '长鑫存储技术有限公司', '长鑫科技集团股份有限公司'],
  industry: '半导体',
  supportStatus: 'supported',
  direction: 'ClassificationOne',
  sources: [
    { ...site, id: 8531, channel: 'intern', route: 'intern', categories: ['3'] },
    { ...site, id: 8532, channel: 'campus', route: 'campus', categories: ['2'] },
    {
      ...site,
      id: 8533,
      channel: 'social',
      route: 'social',
      categories: ['1', '5'],
      detailRouteByCategory: { '5': '5' },
    },
  ],
});
