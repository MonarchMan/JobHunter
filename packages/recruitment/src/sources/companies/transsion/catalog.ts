import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const site = { host: 'transsion.zhiye.com', portalId: '3be012d3-6898-43a5-8385-e8b221de15f6' };

/** 传音按官网招聘类别分流。校招合并雏鹰、AI 专项、海东青和校园大使，详情仍回到各自分区。 */
export const companySourceMember = defineBeisenCompany({
  id: 803,
  slug: 'transsion',
  name: '传音',
  aliases: ['传音控股', '深圳传音控股股份有限公司', 'Transsion'],
  industry: '互联网/科技',
  supportStatus: 'supported',
  direction: 'ClassificationOne',
  sources: [
    { ...site, id: 8031, channel: 'intern', route: 'intern', categories: ['3'] },
    {
      ...site,
      id: 8032,
      channel: 'campus',
      route: 'campus',
      categories: ['2', '4', '5', '6'],
      detailRouteByCategory: { '4': '4', '5': '5', '6': '6' },
    },
    { ...site, id: 8033, channel: 'social', route: 'social', categories: ['1'] },
  ],
});
