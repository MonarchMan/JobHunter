import { smartManufacturingDirections } from '../../../domain/job/industries/smart-manufacturing.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as dji } from '../../companies/dji/catalog.js';
import { companySourceMember as inovance } from '../../companies/inovance/catalog.js';
import { companySourceMember as hikrobot } from '../../companies/hikrobot/catalog.js';
import { companySourceMember as estun } from '../../companies/estun/catalog.js';
import { companySourceMember as lead } from '../../companies/lead/catalog.js';
import { companySourceMember as unitree } from '../../companies/unitree/catalog.js';

/** 智能制造的六家公司纯清单，不加载网络、浏览器或持久化实现。 */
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
    },
    description:
      '智能制造涉及工业自动化、机器人与智能装备。以自动化产线为例，机器视觉负责识别和定位工件，控制系统计算动作指令，电机和机械机构完成搬运或加工。\n\n' +
      '这个来源包收录机器人、工业自动化和智能装备企业的官方招聘入口，包括大疆、汇川技术、海康机器人和宇树科技等。关注机械设计、电气控制或嵌入式开发时，可以从熟悉的技术方向出发，看看哪些企业有相关岗位。\n\n' +
      '各家公司接入的招聘渠道不同。例如，大疆可以分别查看实习和校招来源，宇树科技当前接入的是社招。选定渠道并同步后，可以在职位页比较岗位职责、工作地点和技能要求，并查看对应的官网招聘信息。',
  },
  companies: [dji, inovance, hikrobot, estun, lead, unitree],
};
