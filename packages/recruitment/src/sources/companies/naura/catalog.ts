import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const site = { host: 'career.naura.com', portalId: '16b1029a-bde1-4b4b-b2d1-f4fc052b5202' };
const campus = {
  ...site,
  route: 'campus',
  categories: ['2'],
  separateInterns: true,
  allowOtherCampusKind: true,
} as const;

/** 北方华创校招同时发布实习及用工性质为「其他」的校园大使。多数记录不含职类，保留全量读取。 */
export const companySourceMember = defineBeisenCompany({
  id: 854,
  slug: 'naura',
  name: '北方华创',
  aliases: ['NAURA', '北方华创科技集团股份有限公司', '北京北方华创微电子装备有限公司'],
  industry: '半导体',
  supportStatus: 'supported',
  sources: [
    { ...campus, id: 8541, channel: 'intern' },
    { ...campus, id: 8542, channel: 'campus' },
    { ...site, id: 8543, channel: 'social', route: 'social', categories: ['1'] },
  ],
});
