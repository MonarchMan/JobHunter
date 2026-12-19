import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'cicc.zhiye.com';
/** 自定义招聘页的列表请求与首页模板声明的门户编号不同，以在用列表为准。 */
const portalId = '1bb97a43-1bb9-42c2-b5c6-19ddc82c0cb9';

/** 项目实习与社招独立。校园招聘、暑期实习共用类别 2，仅保留两处人工入口至本届招聘季末。 */
export const companySourceMember = defineBeisenCompany({
  id: 616,
  slug: 'cicc',
  supportStatus: 'supported',
  name: '中金公司',
  industry: '量化与证券',
  aliases: ['中国国际金融股份有限公司', 'CICC'],
  links: {
    intern: {
      'summer-intern': {
        label: '暑期实习网申',
        url: 'https://cicc.zhiye.com/custom/summer',
        expiresAt: '2027-07-01T00:00:00+08:00',
      },
    },
    campus: {
      'campus-jobs': {
        label: '校招岗位网申',
        url: 'https://cicc.zhiye.com/custom/campus',
        expiresAt: '2027-07-01T00:00:00+08:00',
      },
    },
  },
  sources: [
    {
      id: 2248,
      channel: 'intern',
      host,
      route: 'intern',
      categories: ['3'],
      portalId,
      entryPath: '/custom/project',
    },
    {
      id: 2250,
      channel: 'social',
      host,
      route: 'social',
      categories: ['1'],
      portalId,
      entryPath: '/custom/social',
    },
  ],
});
