import { artificialIntelligenceDirections } from '../../../domain/job/industries/artificial-intelligence.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as baichuan } from '../../companies/baichuan/catalog.js';
import { companySourceMember as infinigence } from '../../companies/infinigence/catalog.js';
import { companySourceMember as modelbest } from '../../companies/modelbest/catalog.js';
import { companySourceMember as minimax } from '../../companies/minimax/catalog.js';
import { companySourceMember as dptechnology } from '../../companies/dptechnology/catalog.js';
import { companySourceMember as sensetime } from '../../companies/sensetime/catalog.js';
import { companySourceMember as lingyi } from '../../companies/lingyi/catalog.js';
import { companySourceMember as moonshot } from '../../companies/moonshot/catalog.js';
import { companySourceMember as stepfun } from '../../companies/stepfun/catalog.js';
import { companySourceMember as deepseek } from '../../companies/deepseek/catalog.js';
import { companySourceMember as zhipu } from '../../companies/zhipu/catalog.js';
import { companySourceMember as aisphere } from '../../companies/aisphere/catalog.js';
import { companySourceMember as shengshu } from '../../companies/shengshu/catalog.js';
import { companySourceMember as deeplang } from '../../companies/deeplang/catalog.js';
import { companySourceMember as mobvoi } from '../../companies/mobvoi/catalog.js';

/** 人工智能企业的模型研发、算力基础设施和应用招聘入口。 */
export const artificialIntelligenceIndustryPackage: IndustrySourcePackage = {
  ...artificialIntelligenceDirections,
  industry: '人工智能',
  version: '0.1.0',
  enabledByDefault: false,
  extension: {
    media: {
      'industry.artificial-intelligence': 'network.svg',
      'company.baichuan': 'baichuan.png',
      'company.infinigence': 'infinigence.ico',
      'company.modelbest': 'modelbest.png',
      'company.minimax': 'minimax.ico',
      'company.dptechnology': 'dptechnology.png',
      'company.sensetime': 'sensetime.ico',
      'company.lingyi': 'lingyi.png',
      'company.moonshot': 'moonshot.ico',
      'company.stepfun': 'stepfun.svg',
      'company.deepseek': 'deepseek.svg',
      'company.zhipu': 'zhipu.png',
      'company.aisphere': 'aisphere.png',
      'company.shengshu': 'shengshu.png',
      'company.deeplang': 'deeplang.ico',
      'company.mobvoi': 'mobvoi.png',
    },
    description:
      '覆盖基础模型、多模态应用、科学计算与算力平台。启用后可按企业同步官网职位，在职位页筛选模型预训练、分布式训练和模型推理等方向。',
  },
  companies: [
    baichuan,
    infinigence,
    modelbest,
    minimax,
    dptechnology,
    sensetime,
    lingyi,
    moonshot,
    stepfun,
    deepseek,
    zhipu,
    aisphere,
    shengshu,
    deeplang,
    mobvoi,
  ],
};
