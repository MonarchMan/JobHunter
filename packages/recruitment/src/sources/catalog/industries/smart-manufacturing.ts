import { smartManufacturingDirections } from '../../../domain/job/industries/smart-manufacturing.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as dji } from '../../companies/dji/catalog.js';
import { companySourceMember as inovance } from '../../companies/inovance/catalog.js';
import { companySourceMember as hikrobot } from '../../companies/hikrobot/catalog.js';
import { companySourceMember as estun } from '../../companies/estun/catalog.js';
import { companySourceMember as lead } from '../../companies/lead/catalog.js';
import { companySourceMember as unitree } from '../../companies/unitree/catalog.js';
import { companySourceMember as insta360 } from '../../companies/insta360/catalog.js';
import { companySourceMember as roborock } from '../../companies/roborock/catalog.js';
import { companySourceMember as dreame } from '../../companies/dreame/catalog.js';
import { companySourceMember as bambulab } from '../../companies/bambulab/catalog.js';
import { companySourceMember as anker } from '../../companies/anker/catalog.js';
import { companySourceMember as ecovacs } from '../../companies/ecovacs/catalog.js';
import { companySourceMember as mammotion } from '../../companies/mammotion/catalog.js';
import { companySourceMember as fscut } from '../../companies/fscut/catalog.js';
import { companySourceMember as jaka } from '../../companies/jaka/catalog.js';
import { companySourceMember as opt } from '../../companies/opt/catalog.js';
import { companySourceMember as supcon } from '../../companies/supcon/catalog.js';
import { companySourceMember as mechmind } from '../../companies/mechmind/catalog.js';
import { companySourceMember as efort } from '../../companies/efort/catalog.js';
import { companySourceMember as sany } from '../../companies/sany/catalog.js';

/** 智能制造的公司纯清单，不加载网络、浏览器或持久化实现。 */
export const smartManufacturingIndustryPackage: IndustrySourcePackage = {
  ...smartManufacturingDirections,
  industry: '智能制造',
  version: '0.2.1',
  extension: {
    media: {
      'industry.smart-manufacturing': 'factory.svg',
      'company.dji': 'dji.png',
      'company.inovance': 'inovance.svg',
      'company.hikrobot': 'hikrobot.ico',
      'company.estun': 'estun.png',
      'company.lead': 'lead.ico',
      'company.unitree': 'unitree.svg',
      'company.insta360': 'insta360.svg',
      'company.roborock': 'roborock.svg',
      'company.dreame': 'dreame.svg',
      'company.bambulab': 'bambulab.png',
      'company.anker': 'anker.png',
      'company.ecovacs': 'ecovacs.png',
      'company.mammotion': 'mammotion.svg',
      'company.fscut': 'fscut.png',
      'company.jaka': 'jaka.png',
      'company.opt': 'opt.ico',
      'company.supcon': 'supcon.svg',
      'company.mechmind': 'mechmind.png',
      'company.efort': 'efort.ico',
      'company.sany': 'sany.png',
    },
    description:
      '智能制造把产品设计、生产设备、质量检测和工厂管理连接起来，让生产团队能根据现场数据调整制造过程。自动化设备可以按程序反复执行同一个动作。智能制造更进一步，帮助工厂在订单、材料或设备状态发生变化时及时调整生产。\n\n' +
      '在一条生产多种型号零件的加工线上，每次切换订单，生产管理系统都会把对应的图纸和加工参数发给机床。检测设备逐件记录尺寸，发现偏差持续增大时，工程师可以追溯到具体机床和加工批次，检查刀具是否磨损，及时安排维护。\n\n' +
      '智能制造插件收录工业自动化、机器人和智能硬件企业的招聘官网。做过机械设计、嵌入式开发或图像处理，可以在这里比较工业机械臂、家用清洁机器人、运动相机和 3D 打印机等产品的研发岗位。\n\n' +
      '## 一条自动化产线上的分工\n\n' +
      '- 机器视觉负责定位工件、测量尺寸、识别表面缺陷。可以从海康机器人的「视觉算法」和「光学设计」岗位了解算法与成像系统各自的要求。\n' +
      '- 运动控制负责让电机按设定的速度和位置运行。关注汇川技术等企业时，可以试试「电机控制」「伺服」等关键词。\n' +
      '- 设备调试需要把相机、控制器和机械臂连接起来，在现场排查抓取偏差、动作不同步等问题。阅读职责时也要留意出差和驻场安排。\n\n' +
      '## 查找影像研发实习\n\n' +
      '在「来源」找到影石，选择实习渠道并同步。插件会从影石的校园招聘和社会招聘两个入口收集实习岗位。再到「职位」选择影石，分别搜索「图像」和「光学」，对照岗位要求，看看团队更看重图像处理经验还是镜头设计与测试经验。',
  },
  companies: [
    dji,
    inovance,
    hikrobot,
    estun,
    lead,
    unitree,
    insta360,
    roborock,
    dreame,
    bambulab,
    anker,
    ecovacs,
    mammotion,
    fscut,
    jaka,
    opt,
    supcon,
    mechmind,
    efort,
    sany,
  ],
};
