import { definePlatform } from '../definition.js';

/** 前程无忧的稳定身份、显示名称及允许的连接参数。 */
export const job51Definition = definePlatform({
  label: '前程无忧',
  version: '0.1.0',
  extension: {
    media: { 'platform.51job': '51job.jpg' },
    description:
      '前程无忧（51job）是一家综合人力资源服务平台，提供社会招聘和校园招聘。除按职位搜索外，求职者也可以通过企业校招专题了解招聘对象、岗位方向和申请安排。\n\n' +
      '这个插件从前程无忧搜索你的意向岗位，把职位说明、招聘公司和原始招聘链接保存在一起。找校招时尤其方便，因为企业常把多个岗位放在同一个招聘专题里，每个岗位的职责和要求却各有不同。\n\n' +
      '例如，同一家公司的研发岗和测试岗即使共用一个校招专题，插件也会按职位编号分别保存。你可以先在 JobHunter 里比较两份岗位说明，再从选中的职位打开企业招聘专题，查看投递安排。',
  },
  baseUrl: 'https://www.51job.com',
  entryUrl: 'https://we.51job.com/pc/search',
  sourceId: '018f0000-0000-7000-8300-000000000003',
  taskLabel: '前程无忧',
  connectionModes: [{ mode: 'http', accepts: ['entry', 'search', 'target'] }],
  supportsCity: false,
  supportsResume: false,
});
