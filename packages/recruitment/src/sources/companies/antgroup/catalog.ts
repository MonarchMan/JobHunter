import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

export const origin = 'https://talent.antgroup.com';
export const campusEntry = origin + '/campus-full-list';

/** 应届和实习共用一份官方列表。招聘批次而非活动名称决定职位性质。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 881,
  slug: 'antgroup',
  name: '蚂蚁集团',
  aliases: ['蚂蚁科技集团股份有限公司', 'Ant Group', '蚂蚁金服'],
  industry: '金融科技',
  portals: [
    {
      sourceId: 8811,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: campusEntry,
    },
    {
      sourceId: 8812,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: campusEntry,
    },
    {
      sourceId: 8813,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: origin + '/off-campus',
    },
  ],
});
