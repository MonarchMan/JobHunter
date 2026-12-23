import type { IndustryDirections } from '../direction-contract.js';

/** 部分模型企业在训练研究员职称中插入并列研究方向，只有完整职称才可省略该括注。 */
export const trainingResearchQualifier = /(?<=[预后]训练)[（(]数据[/／]算法[）)](?=研究员)/gu;

/** 训练、推理与基础设施职责来自模型企业的职位名称，泛称大模型仍归公共算法方向。 */
export const artificialIntelligenceDirections = {
  key: 'artificial-intelligence',
  jobDirections: [
    { family: '研发', name: '自然语言处理', aliases: ['NLP算法', 'NLP工程师'] },
    {
      family: '研发',
      name: '模型预训练',
      aliases: [
        '多模态预训练',
        '预训练算法',
        '预训练数据算法',
        '预训练研究员',
        '大模型算法工程师-预训练',
      ],
    },
    {
      family: '研发',
      name: '模型后训练',
      aliases: ['后训练算法', '后训练研究员', '大模型算法工程师-后训练'],
    },
    { family: '研发', name: '分布式训练', aliases: ['训练框架'] },
    { family: '研发', name: '模型推理', aliases: ['推理框架', '推理优化', '推理系统'] },
    { family: '研发', name: 'AI 基础设施', aliases: ['AI Infra', 'AI基础设施'] },
  ],
} as const satisfies IndustryDirections;
