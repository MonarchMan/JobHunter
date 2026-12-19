import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 校园门户的项目类型来自 projectType 字典，人才项目和应届生分区独立翻页。 */
export const campusProjects = [
  { sourceId: 8021, channel: 'intern', type: 2, key: 'lenovo.intern' },
  { sourceId: 8022, channel: 'campus', type: 1, key: 'lenovo.campus' },
  { sourceId: 8023, channel: 'campus', type: 3, key: 'lenovo.campus.leaders' },
] as const;

/** 官网投递页直接定位到对应项目，不绑定招聘年份。 */
export function campusEntry(type: number): string {
  return `https://talent.lenovo.com.cn/position?projectType=${String(type)}`;
}

/** 全球站选择中国和社会招聘后生成的公开列表，省、市均不设限。 */
export const socialEntry =
  'https://jobs.lenovo.com/zh_CN/careers/SearchJobs/?13036=%5B12016619%5D&13036_format=6621&7715=%5B327883%5D&7715_format=3083&listFilterMode=1&jobRecordsPerPage=10';

/** 联想校园门户和全球社招站分开维护招聘项目与职位编号。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 802,
  slug: 'lenovo',
  name: '联想',
  aliases: ['联想集团', '联想（北京）有限公司', 'Lenovo'],
  industry: '互联网/科技',
  portals: [
    ...campusProjects.map(({ sourceId, channel, type }) => ({
      sourceId,
      channel,
      recruitmentType: 'campus' as const,
      url: campusEntry(type),
      supported: true,
      ...(type === 3 ? { partition: 'leaders' } : {}),
    })),
    {
      sourceId: 8024,
      channel: 'social',
      recruitmentType: 'social',
      url: socialEntry,
      supported: true,
    },
  ],
});
