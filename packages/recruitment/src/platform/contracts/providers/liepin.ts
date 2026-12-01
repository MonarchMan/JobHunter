import { definePlatform } from '../definition.js';

/** 猎聘的稳定身份、显示名称及允许的连接参数。 */
export const liepinDefinition = definePlatform({
  label: '猎聘',
  version: '0.1.0',
  extension: {
    media: { 'platform.liepin': 'liepin.jpg' },
    description:
      '猎聘面向中高端人才招聘，职位既有企业直接发布的，也有猎头受企业委托寻访的。求职者可以查看职位由谁发布，再与企业招聘人员或猎头沟通岗位职责、团队情况和经验要求。\n\n' +
      '这个插件按你的意向岗位搜索猎聘，把分散在多个详情页里的职位整理到一起。如果你想比较几家公司对同一岗位的经验要求，可以在来源页选择猎聘并获取职位，再到职位页逐条查看公司、岗位职责和任职条件。\n\n' +
      '网页模式会保留搜索列表的翻页位置，在另一个页面读取详情。插件核对职位和公司后保存正文，也会记下猎聘提供的发布日期，方便你判断哪些机会值得先看。',
  },
  baseUrl: 'https://www.liepin.com',
  entryUrl: 'https://c.liepin.com/',
  sourceId: '018f0000-0000-7000-8300-000000000004',
  taskLabel: '猎聘平台浏览',
  connectionModes: [
    { mode: 'browser', accepts: ['search'] },
    { mode: 'http', accepts: ['entry', 'search', 'target'] },
  ],
  supportsCity: false,
  supportsResume: false,
});
