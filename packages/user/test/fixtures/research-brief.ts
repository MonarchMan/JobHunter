import type { ExternalResearchInput } from '@jobhunter/user/ports/index';
import type { ExperienceResearchBrief, CommunityResearchBundle } from '@jobhunter/user/domain';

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

/** 两种本地执行器与网页采集共用合成输入，各场景按需缩减配额。 */
export const researchInput: ExternalResearchInput = {
  requestId: '018f0000-0000-7000-8000-000000000024',
  requestFingerprint: 'a'.repeat(64),
  brief: researchBrief,
  prompt: '研究公开面经并输出 JSON。',
  outputSchema: { type: 'object' },
  collectionPlan: {
    version: 'community-browser-collection@v2',
    queries: ['大模型算法 面经'],
    priorityQueryCount: 0,
    relevanceTerms: ['大模型算法'],
    maximumSources: 2,
  },
  browserPolicy: {
    allowedDomains: [],
    blockedDomains: [],
    maximumSearches: 3,
    maximumPages: 5,
    maximumReadCalls: 5,
    maximumPageCharacters: 40_000,
    maximumTotalCharacters: 80_000,
    navigationTimeoutMs: 20_000,
  },
  maximumOutputBytes: 2 * 1024 * 1024,
  timeoutMs: 15 * 60_000,
};

export const sourceUrl = 'https://www.nowcoder.com/discuss/123456';
export const question = 'SFT 训练不稳定时如何排查和优化？';
export const retrievedAt = '2026-09-29T08:00:00.000Z';

/** 构造配置模型输出的标准研究包。 */
export function researchBundle(
  questionText = question,
  answerExcerpt: string | null = null,
  topics: string[] = ['SFT'],
): CommunityResearchBundle {
  return {
    schemaVersion: 'community-research-bundle@v2',
    requestFingerprint: 'a'.repeat(64),
    generatedAt: retrievedAt,
    sources: [{ url: sourceUrl, title: '模型标题', publishedAt: null, retrievedAt }],
    experiences: [
      {
        company: null,
        role: '大模型算法',
        stage: null,
        occurredAt: null,
        sourceUrl,
        questions: [{ text: questionText, answerExcerpt, topics }],
      },
    ],
    warnings: [],
  } as const;
}
