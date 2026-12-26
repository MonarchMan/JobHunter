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
      '人工智能研究如何让计算机识别事物、理解语言、推理和决策。以语音助手为例，听清一句话、判断说话人想办什么事、组织回答，分别涉及语音识别、语言理解和内容生成。\n\n' +
      '早期的专家系统依靠人把专业知识写成规则。机器学习让计算机能从大量样本中归纳规律。随着深度学习的发展，同一个基础模型经过训练和调整，可以承担翻译、摘要、问答等多种任务。围绕这些模型，有的团队研究如何提高回答的准确性，有的提供训练所需的算力，还有的把模型接入办公软件、搜索引擎或科研工具。\n\n' +
      '人工智能插件汇集了深度求索、月之暗面、智谱、无问芯穹等企业的官网职位，方便你按工作内容比较基础模型、多模态应用、科学计算和算力平台的研发机会。\n\n' +
      '## 从职位描述中辨认研发方向\n\n' +
      '- 模型预训练和后训练都涉及训练数据。前者常关注语料配比、模型结构和训练稳定性，后者更关注指令微调、强化学习和回答质量评测。\n' +
      '- 分布式训练和 AI 基础设施侧重多台机器如何协同工作。训练框架、通信优化和集群调度都是常见关键词。\n' +
      '- 模型推理关注模型上线后的响应速度和资源消耗。可以留意推理框架、算子优化、量化和显存管理。\n\n' +
      '## 查找推理优化实习\n\n' +
      '在「来源」中同步目标企业的实习渠道，再到「官网职位」把招聘类别设为「实习」，用「模型推理」筛选职位类别。\n\n' +
      '想扩大范围时，把职位类别改回「全部」，搜索关键词「推理」。搜索范围包括职位描述，因此也能找到标题只写「大模型系统工程师」、职责中提到推理优化的岗位。',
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
