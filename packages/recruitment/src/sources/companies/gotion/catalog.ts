import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'gotion.zhiye.com';
const portalId = '03791637-1b40-4bb0-a12e-63545b45f982';

/** 国轩高科招聘门户公开的招聘分类与租户身份。 */
export const companySourceMember = defineBeisenCompany({
  id: 240,
  slug: 'gotion',
  direction: 'ClassificationOne',
  supportStatus: 'supported',
  name: '国轩高科',
  industry: '新能源',
  aliases: ['合肥国轩高科动力能源有限公司'],
  sources: [
    { id: 720, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 721, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 722, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
