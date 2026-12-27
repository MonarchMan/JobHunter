import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const entry = 'https://job.10086.cn/personal/job/?zpcode=';
export const cmccPortals = {
  'cmcc.intern': { type: 3, url: entry + '03', category: 'internship' },
  'cmcc.campus': { type: 1, url: entry + '01', category: 'campus' },
  'cmcc.social': { type: 2, url: entry + '02', category: 'social' },
} as const;

/** 中国移动集团站按招聘类型展示下属单位，不依赖某个省公司的专题入口。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 893,
  slug: 'cmcc',
  name: '中国移动',
  aliases: ['中国移动通信集团有限公司', 'China Mobile', 'CMCC'],
  industry: '通信',
  portals: [
    {
      sourceId: 8931,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: cmccPortals['cmcc.intern'].url,
    },
    {
      sourceId: 8932,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: cmccPortals['cmcc.campus'].url,
    },
    {
      sourceId: 8933,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: cmccPortals['cmcc.social'].url,
    },
  ],
});
