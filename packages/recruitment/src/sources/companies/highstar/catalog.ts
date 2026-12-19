import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

/** 海四达公开校招和社招，内部推荐入口不参与官网采集。 */
export const companySourceMember = defineBeisenCompany({
  id: 205,
  slug: 'highstar',
  direction: 'ClassificationOne',
  supportStatus: 'supported',
  name: '海四达',
  industry: '新能源',
  aliases: ['江苏海四达电源有限公司'],
  sources: [
    {
      id: 612,
      channel: 'campus',
      host: 'highstar.zhiye.com',
      route: 'campus',
      categories: ['2'],
      portalId: '',
    },
    {
      id: 613,
      channel: 'social',
      host: 'highstar.zhiye.com',
      route: 'social',
      categories: ['1'],
      portalId: '',
    },
  ],
});
