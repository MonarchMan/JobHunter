import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'xztechai.zhiye.com';
const portalId = '8fdcb47b-45e5-4223-9e2a-ed96dbc89b02';

/** 曦智另有公开实习生分区，按职位的类别 3 归入实习。 */
export const companySourceMember = defineBeisenCompany({
  id: 454,
  slug: 'xztechai',
  direction: ['social'],
  supportStatus: 'supported',
  name: '曦智科技',
  industry: '通信',
  aliases: ['上海曦智', 'Lightelligence'],
  sources: [
    { id: 1612, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 1613, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 1614, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
