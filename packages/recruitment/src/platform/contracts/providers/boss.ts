import { definePlatform } from '../definition.js';

/** BOSS 直聘的稳定身份、显示名称及允许的连接参数。 */
export const bossDefinition = definePlatform({
  label: 'BOSS 直聘',
  version: '0.1.0',
  extension: {
    media: { 'platform.boss': 'boss.jpg' },
    description:
      'BOSS 直聘于 2014 年上线，是一款以手机端即时沟通为特色的招聘平台。它采用双向推荐的方式，向求职者推荐与求职意向相关的职位，也向招聘者推荐有相应经验的候选人。双方都可以主动发起对话，在发送简历、安排面试之前，先聊聊岗位是否合适。\n\n' +
      '这里的「BOSS」可能是创业公司的创始人、用人团队的负责人，也可能是负责招聘的人力资源专员。以一份软件开发实习为例，招聘专员通常能说明到岗时间、实习周期和转正流程，带队的工程师则更了解实习生能参与哪些项目、谁来指导。\n\n' +
      'JobHunter 可以把几个相近岗位的搜索结果汇集到一起。你可以先比较工作内容，再带着具体问题回到 BOSS 直聘联系招聘者。\n\n' +
      '## 用不同的岗位名称搜索同一个方向\n\n' +
      '同样是做后端开发，有的团队用技术栈命名，有的直接写业务方向。在个人资料的「意向岗位」里用逗号分隔多个名称，例如「后端开发，Java 工程师，支付系统研发」。\n\n' +
      '- 后端开发可以找到不同语言和业务线的服务端岗位。\n' +
      '- Java 工程师适合按已有技术经验找职位，重点看框架和中间件要求。\n' +
      '- 支付系统研发把范围缩小到具体业务，可以进一步了解交易、清结算和对账。\n\n' +
      '## 从搜索结果回到直聊\n\n' +
      '在本机浏览器登录 BOSS 直聘，打开「来源」中的「统一招聘平台」，选择 BOSS 直聘。首次连接时允许使用浏览器登录状态，点击「获取职位」。扩展会逐个搜索意向岗位，同一职位命中多个关键词时只保留一条记录。\n\n' +
      '点击「查看平台职位」，按地点和职位类别缩小范围。打开感兴趣的职位，点击「详情」回到平台。你可以结合描述里的具体项目，向招聘者确认入职后负责哪个模块。扩展不会代你发送消息或投递简历。',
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
