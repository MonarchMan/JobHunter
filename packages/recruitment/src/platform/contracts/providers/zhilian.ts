import { definePlatform } from '../definition.js';

/** 智联招聘的稳定身份、显示名称及允许的连接参数。 */
export const zhilianDefinition = definePlatform({
  label: '智联招聘',
  version: '0.1.0',
  extension: {
    media: { 'platform.zhilian': 'zhilian.jpg' },
    description:
      '智联招聘是一家综合招聘平台，覆盖社会招聘和校园招聘。求职者可以按城市、行业和岗位查找机会，查看企业资料和任职要求，并向感兴趣的职位投递简历。\n\n' +
      '这个插件把智联招聘上的岗位整理到 JobHunter，适合用同一个岗位名称比较多家公司的招聘要求。在浏览器登录智联后，从来源页点击「获取职位」，插件会按个人资料里的意向岗位搜索，把职位正文和发布公司一起保存。\n\n' +
      '如果你只考虑某座城市，使用命令行搜索时可以同时指定关键词和智联城市编号，把范围限定在当地。保存后仍能在职位页查看工作地点、经验要求和原始链接，方便逐条筛选。',
  },
  baseUrl: 'https://www.zhaopin.com',
  entryUrl: 'https://www.zhaopin.com/jobs',
  sourceId: '018f0000-0000-7000-8300-000000000002',
  taskLabel: '智联平台浏览',
  connectionModes: [{ mode: 'http', accepts: ['search', 'target'] }],
  supportsCity: true,
  supportsResume: false,
});
