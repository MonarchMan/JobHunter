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
  version: '0.1.0',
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
      '智能制造涉及工业自动化、机器人与智能装备。以自动化产线为例，机器视觉负责识别和定位工件，控制系统计算动作指令，电机和机械机构完成搬运或加工。\n\n' +
      '这里收录了大疆、汇川技术、海康机器人和宇树科技等企业的招聘官网。关注运动相机和清洁机器人时，也可以查看影石和石头科技的岗位。\n\n' +
      '影石在校园招聘和社会招聘网站上都发布实习岗位，选择实习渠道即可同步两处的职位。',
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
