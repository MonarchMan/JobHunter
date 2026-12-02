import type { ExperienceResearchBrief } from '@jobhunter/user/domain';

/** 浏览器配额、模型提取和本机执行器测试共用的冻结简报。 */
export const researchBrief: ExperienceResearchBrief = {
  targetRoles: ['大模型算法'],
  companies: [],
  locations: [],
  levels: [],
  stages: [],
  dateFrom: null,
  dateTo: null,
  language: 'zh-CN',
  maxSources: 2,
  maxQuestionsPerSource: 30,
  allowedDomains: [],
  blockedDomains: [],
};
