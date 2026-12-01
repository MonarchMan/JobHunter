import { definePlatform } from '../definition.js';

/** BOSS 直聘的稳定身份、显示名称及允许的连接参数。 */
export const bossDefinition = definePlatform({
  label: 'BOSS 直聘',
  version: '0.1.0',
  extension: {
    media: { 'platform.boss': 'boss.jpg' },
    description:
      'BOSS 直聘是一家以在线直聊为特色的招聘平台。求职者浏览职位后，可以直接与发布职位的企业招聘人员或业务负责人沟通，在投递简历前了解团队、工作内容和招聘要求。\n\n' +
      '如果你有几个相近的求职方向，可以用这个插件一起搜索 BOSS 直聘。在个人资料中填好意向岗位，例如「后端开发」和「Java 工程师」，再到来源页选择 BOSS 直聘，点击「获取职位」。插件会通过浏览器逐个搜索这些岗位。\n\n' +
      '同一个职位出现在多组搜索结果里时，只保存一份详情。之后在职位页选择 BOSS 直聘，就能集中查看不同公司的工作地点、薪资和岗位要求，再打开原职位了解详情。',
  },
  baseUrl: 'https://www.zhipin.com/web/geek/jobs',
  entryUrl: 'https://www.zhipin.com/web/geek/jobs',
  sourceId: '018f0000-0000-7000-8300-000000000001',
  taskLabel: 'BOSS 平台浏览',
  connectionModes: [
    { mode: 'browser', accepts: ['entry', 'search', 'target'] },
    { mode: 'http', accepts: ['entry', 'target'] },
  ],
  supportsCity: false,
  supportsResume: true,
});
