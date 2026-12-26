import { gamingDirections } from '../../../domain/job/industries/gaming.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as mihoyo } from '../../companies/mihoyo/catalog.js';
import { companySourceMember as lilithgames } from '../../companies/lilithgames/catalog.js';
import { companySourceMember as boke } from '../../companies/boke/catalog.js';
import { companySourceMember as elex } from '../../companies/elex/catalog.js';
import { companySourceMember as herogames } from '../../companies/herogames/catalog.js';
import { companySourceMember as xd } from '../../companies/xd/catalog.js';
import { companySourceMember as centurygame } from '../../companies/centurygame/catalog.js';
import { companySourceMember as bingchuan } from '../../companies/bingchuan/catalog.js';
import { companySourceMember as wooduan } from '../../companies/wooduan/catalog.js';
import { companySourceMember as hypergryph } from '../../companies/hypergryph/catalog.js';
import { companySourceMember as pwrd } from '../../companies/pwrd/catalog.js';
import { companySourceMember as games37 } from '../../companies/37games/catalog.js';
import { companySourceMember as jzyxgames } from '../../companies/jzyxgames/catalog.js';
import { companySourceMember as papegames } from '../../companies/papegames/catalog.js';
import { companySourceMember as kurogame } from '../../companies/kurogame/catalog.js';

/** 游戏行业复用互联网已有的米哈游成员和媒体标识。 */
export const gamingIndustryPackage: IndustrySourcePackage = {
  ...gamingDirections,
  industry: '游戏',
  version: '0.1.0',
  enabledByDefault: false,
  extension: {
    media: {
      'industry.gaming': 'gamepad.svg',
      'company.lilithgames': 'lilithgames.png',
      'company.boke': 'boke.jpg',
      'company.elex': 'elex.png',
      'company.herogames': 'herogames.png',
      'company.xd': 'xd.jpg',
      'company.centurygame': 'centurygame.png',
      'company.bingchuan': 'bingchuan.jpg',
      'company.wooduan': 'wooduan.png',
      'company.hypergryph': 'hypergryph.ico',
      'company.pwrd': 'pwrd.ico',
      'company.37games': '37games.ico',
      'company.jzyxgames': 'jzyxgames.png',
      'company.papegames': 'papegames.png',
      'company.kurogame': 'kurogame.png',
    },
    description:
      '电子游戏把规则、画面、声音和玩家的选择结合成互动体验。例如在一款赛车游戏里，玩家按下刹车后，程序要计算车速和轮胎抓地力的变化，画面、音效和手柄振动则让玩家感受到路面的差别。团队可以先做出一段能跑的赛道，邀请玩家试驾，再根据反馈调整操控手感。\n\n' +
      '一款游戏从原型到正式发售，还要经过内容制作、性能优化和多轮测试。发行团队负责安排上架、宣传和面向不同地区的本地化工作。对于持续更新的网络游戏，运营团队还需要筹备活动、收集社区反馈，和开发团队一起规划后续版本。\n\n' +
      '游戏插件收录了米哈游、莉莉丝游戏、鹰角网络、叠纸游戏等公司的招聘官网，方便你按职位类别比较不同项目的分工、常用工具和作品集要求。\n\n' +
      '## 以制作一个关卡为例\n\n' +
      '- 游戏策划设计关卡目标、玩家路线和难度变化。职位名称里常见的「关卡策划」「战斗策划」各有侧重，可以在详情里看具体负责哪部分玩法。\n' +
      '- 游戏开发把设计方案做成可玩的原型。做过引擎工具、客户端逻辑或图形渲染，可以结合项目使用的引擎筛选机会。\n' +
      '- 游戏原画、游戏美术和游戏动画分别涉及视觉设定、场景与角色制作、动作表现。准备作品集时，可以对照职位要求选择概念图、模型或动作演示。\n\n' +
      '## 查找策划岗的作品要求\n\n' +
      '在「来源」同步感兴趣的公司后，到「官网职位」选择「游戏策划」，再用关键词「关卡」缩小范围。\n\n' +
      '打开原始招聘链接，核对团队希望看到设计文档、关卡编辑器制作的原型还是可试玩的作品，以及提交格式和附件要求。',
  },
  companies: [
    mihoyo,
    lilithgames,
    boke,
    elex,
    herogames,
    xd,
    centurygame,
    bingchuan,
    wooduan,
    hypergryph,
    pwrd,
    games37,
    jzyxgames,
    papegames,
    kurogame,
  ],
};
