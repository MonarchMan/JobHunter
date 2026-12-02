import { createDayeeCompanyMember, type DayeeCompany } from '../../catalog/definitions/dayee.js';

/** 中伟新材料总部入口和国际社招入口分别绑定其官网套件。 */
export const site: DayeeCompany = {
  id: 223,
  slug: 'cngr',
  name: '中伟新材料',
  aliases: ['中伟新材', '中伟控股集团'],
  partitions: [
    { id: 669, supported: true, channel: 'campus', type: 1, suite: 'SU61ebbdfdbef57c632beecbc5' },
    { id: 670, supported: true, channel: 'social', type: 2, suite: 'SU61ebbdfdbef57c632beecbc5' },
  ],
};
export const companySourceMember = createDayeeCompanyMember(site);
