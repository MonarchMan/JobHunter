import {
  communityResearchSchemaVersion,
  experienceResearchBriefSchema,
  researchRequestFingerprint,
  type CommunityResearchBundle,
  type ExperienceResearchBrief,
} from '@jobhunter/user/domain';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  communityResearchJsonSchema,
  createCommunityResearchCollectionPlan,
  normalizeCommunityResearchBundle,
  renderCommunityResearchPrompt,
} from '@jobhunter/user/interview';

const brief: ExperienceResearchBrief = {
  targetRoles: ['后端工程师'],
  companies: [],
  locations: [],
  levels: [],
  stages: [],
  dateFrom: null,
  dateTo: null,
  language: 'zh-CN',
  maxSources: 2,
  maxQuestionsPerSource: 2,
  allowedDomains: ['nowcoder.com'],
  blockedDomains: ['ads.nowcoder.com'],
};

/** 构造测试输入或执行断言的辅助逻辑。 */
function bundle(): CommunityResearchBundle {
  const fingerprint = researchRequestFingerprint(brief);
  return {
    schemaVersion: communityResearchSchemaVersion,
    requestFingerprint: fingerprint,
    generatedAt: '2026-08-30T08:00:00.000Z',
    sources: [
      {
        url: 'https://NOWCODER.com/interview/1#questions',
        title: '后端面试经历',
        publishedAt: null,
        retrievedAt: '2026-08-30T07:00:00.000Z',
      },
    ],
    experiences: [
      {
        company: '示例科技',
        role: '后端工程师',
        stage: '一面',
        occurredAt: null,
        sourceUrl: 'https://nowcoder.com/interview/1',
        questions: [
          {
            text: '如何  定位\n慢查询？',
            answerExcerpt: '原文只提到了执行计划。',
            topics: ['数据库', '数据库'],
          },
          {
            text: '如何 定位 慢查询?',
            answerExcerpt: null,
            topics: ['SQL'],
          },
        ],
      },
    ],
    warnings: [],
  };
}

describe('community research prompt and normalization', () => {
  it('仅展开内置模板，岗位文本中的占位符和替换字符按原文保留', () => {
    const target = '开发 {{requestFingerprint}} $&';
    const prompt = renderCommunityResearchPrompt({ ...brief, targetRoles: [target] }, 'fixed');
    expect(prompt).toContain('- 目标岗位：' + target + '\n');
    expect(prompt).toContain('- 请求指纹：fixed\n');
    expect(prompt.endsWith('requestFingerprint 精确设为 fixed。')).toBe(true);
  });

  it('renders a frozen prompt and a strict machine-readable output schema', () => {
    const fingerprint = researchRequestFingerprint(brief);
    const prompt = renderCommunityResearchPrompt(brief, fingerprint);
    const schema = communityResearchJsonSchema();

    expect(prompt).toContain(fingerprint);
    expect(prompt).not.toContain('Prompt 版本');
    expect(prompt).toContain('不得补写标准答案');
    expect(prompt).toContain('JobHunter 预采集证据包');
    expect(prompt).toContain('不得调用 MCP、Shell、终端、本地文件、通用浏览器');
    expect(prompt).toContain('语义级归并');
    expect(prompt).toContain('同一编号含连续追问时保留完整题干');
    expect(prompt).toContain('不得为了合并而补写答案');
    expect(prompt).toContain('不要输出或保存问题周边的证据摘录');
    expect(schema).toMatchObject({ type: 'object' });
    expect(JSON.stringify(schema)).not.toContain('evidenceExcerpt');
  });

  it('rejects legacy bundles that still contain evidence excerpts', () => {
    const value = bundle();
    const firstExperience = value.experiences[0];
    const firstQuestion = firstExperience?.questions[0];
    if (!firstExperience || !firstQuestion) throw new Error('Expected a research fixture.');

    expect(() =>
      normalizeCommunityResearchBundle({
        value: {
          ...value,
          experiences: [
            {
              ...firstExperience,
              questions: [{ ...firstQuestion, evidenceExcerpt: '不应进入本地存储的正文。' }],
            },
          ],
        },
        brief,
        expectedFingerprint: researchRequestFingerprint(brief),
      }),
    ).toThrow();
  });

  it('每篇允许 50 道题，并按任务创建时的较低上限校验导入', () => {
    const fullBrief = experienceResearchBriefSchema.parse({ ...brief, maxQuestionsPerSource: 50 });
    expect(
      experienceResearchBriefSchema.safeParse({ ...brief, maxQuestionsPerSource: 51 }).success,
    ).toBe(false);
    const questions = Array.from({ length: 50 }, (_, index) => ({
      text: `如何处理第 ${String(index + 1)} 种数据库故障？`,
      answerExcerpt: null,
      topics: [],
    }));
    const sourceBundle = bundle();
    const experience = { ...sourceBundle.experiences[0], questions };
    const deliverySchema = z.fromJSONSchema(communityResearchJsonSchema());
    expect(deliverySchema.safeParse({ ...sourceBundle, experiences: [experience] }).success).toBe(
      true,
    );
    const extraQuestion = { text: '如何恢复数据库副本？', answerExcerpt: null, topics: [] };
    expect(
      deliverySchema.safeParse({
        ...sourceBundle,
        experiences: [{ ...experience, questions: [...questions, extraQuestion] }],
      }).success,
    ).toBe(false);
    function importQuestions(
      frozenBrief: ExperienceResearchBrief,
      experiences: unknown[],
    ): CommunityResearchBundle {
      const fingerprint = researchRequestFingerprint(frozenBrief);
      return normalizeCommunityResearchBundle({
        value: { ...sourceBundle, requestFingerprint: fingerprint, experiences },
        brief: frozenBrief,
        expectedFingerprint: fingerprint,
      });
    }
    expect(importQuestions(fullBrief, [experience]).experiences[0]?.questions).toHaveLength(50);
    expect(() => importQuestions(brief, [experience])).toThrow(/per-source question limit/u);
    expect(() =>
      importQuestions(fullBrief, [
        experience,
        {
          ...experience,
          stage: '二面',
          questions: [extraQuestion],
        },
      ]),
    ).toThrow(/per-source question limit/u);
  });

  it('prioritizes stable domain-by-role queries and uses generic queries only as budget allows', () => {
    const planBrief: ExperienceResearchBrief = {
      ...brief,
      targetRoles: ['大模型算法', ' 大模型应用开发 ', '大模型算法'],
      companies: [],
      maxSources: 4,
      allowedDomains: ['NOWCODER.COM.', 'nowcoder.com'],
    };

    expect(createCommunityResearchCollectionPlan(planBrief, 3)).toEqual({
      version: 'community-browser-collection@v2',
      queries: [
        'site:nowcoder.com 大模型应用开发 面经 面试 技术问题',
        'site:nowcoder.com 大模型算法 面经 面试 技术问题',
        '大模型应用开发 面经 面试 技术问题',
      ],
      priorityQueryCount: 2,
      relevanceTerms: ['大模型应用开发', '大模型', '大模型算法'],
      maximumSources: 4,
    });

    expect(createCommunityResearchCollectionPlan(planBrief, 2)).toMatchObject({
      queries: [
        'site:nowcoder.com 大模型应用开发 面经 面试 技术问题',
        'site:nowcoder.com 大模型算法 面经 面试 技术问题',
      ],
      priorityQueryCount: 2,
    });
  });

  it('keeps the generic query order and zero priority when no domain is allowed', () => {
    const plan = createCommunityResearchCollectionPlan(
      {
        ...brief,
        targetRoles: ['大模型算法', '大模型应用开发'],
        companies: [],
        allowedDomains: [],
        blockedDomains: [],
        maxSources: 4,
      },
      3,
    );

    expect(plan).toMatchObject({
      version: 'community-browser-collection@v2',
      queries: [
        '大模型应用开发 面经 面试 技术问题',
        '大模型算法 面经 面试 技术问题',
        '大模型应用开发 大模型算法 项目追问 系统设计 面经',
      ],
      priorityQueryCount: 0,
    });
  });

  it('canonicalizes source URLs and removes only exact duplicate questions', () => {
    const normalized = normalizeCommunityResearchBundle({
      value: bundle(),
      brief,
      expectedFingerprint: researchRequestFingerprint(brief),
    });

    expect(normalized.sources[0]?.url).toBe('https://nowcoder.com/interview/1');
    expect(normalized.experiences[0]?.questions).toEqual([
      expect.objectContaining({
        text: '如何  定位\n慢查询？',
        answerExcerpt: '原文只提到了执行计划。',
        topics: ['数据库'],
      }),
    ]);
  });

  it('rejects fingerprint, domain and per-source limit violations', () => {
    const value = bundle();
    expect(() =>
      normalizeCommunityResearchBundle({
        value: { ...value, requestFingerprint: '0'.repeat(64) },
        brief,
        expectedFingerprint: researchRequestFingerprint(brief),
      }),
    ).toThrow(/fingerprint/u);
    expect(() =>
      normalizeCommunityResearchBundle({
        value: {
          ...value,
          sources: [{ ...value.sources[0], url: 'https://outside.acme.dev/interview/1' }],
          experiences: [
            { ...value.experiences[0], sourceUrl: 'https://outside.acme.dev/interview/1' },
          ],
        },
        brief,
        expectedFingerprint: researchRequestFingerprint(brief),
      }),
    ).toThrow(/allowed domains/u);
    expect(() =>
      normalizeCommunityResearchBundle({
        value: {
          ...value,
          experiences: [
            ...value.experiences,
            {
              ...value.experiences[0],
              questions: [
                {
                  ...value.experiences[0]?.questions[0],
                  text: '如何设计备份策略？',
                },
                {
                  ...value.experiences[0]?.questions[0],
                  text: '如何验证恢复流程？',
                },
              ],
            },
          ],
        },
        brief,
        expectedFingerprint: researchRequestFingerprint(brief),
      }),
    ).toThrow(/per-source question limit/u);
  });

  it('rejects a bundle made entirely of retrieval-failure placeholders', () => {
    const value = bundle();
    expect(() =>
      normalizeCommunityResearchBundle({
        value: {
          ...value,
          sources: [
            {
              ...value.sources[0],
              title: 'Live web search is unavailable',
            },
          ],
          experiences: [
            {
              ...value.experiences[0],
              questions: [
                {
                  text: 'Unable to retrieve any interview reports or results.',
                  answerExcerpt: null,
                  topics: [],
                },
              ],
            },
          ],
          warnings: ['Web browsing is disabled, so this is placeholder data.'],
        },
        brief,
        expectedFingerprint: researchRequestFingerprint(brief),
      }),
    ).toThrow(/no verifiable interview findings/u);
  });

  it('rejects Chinese no-result wording without depending on one exact failure sentence', () => {
    const value = bundle();
    expect(() =>
      normalizeCommunityResearchBundle({
        value: {
          ...value,
          sources: [{ ...value.sources[0], title: '当前环境不支持联网检索' }],
          experiences: [
            {
              ...value.experiences[0],
              questions: [
                {
                  text: '未能检索到可核验的公开面经',
                  answerExcerpt: null,
                  topics: [],
                },
              ],
            },
          ],
          warnings: ['无可用研究结果。'],
        },
        brief,
        expectedFingerprint: researchRequestFingerprint(brief),
      }),
    ).toThrow(/no verifiable interview findings/u);
  });

  it('does not reject real findings merely because the bundle includes a search warning', () => {
    const value = bundle();
    const normalized = normalizeCommunityResearchBundle({
      value: {
        ...value,
        warnings: ['Unable to retrieve one additional interview source.'],
      },
      brief,
      expectedFingerprint: researchRequestFingerprint(brief),
    });

    expect(normalized.experiences[0]?.questions[0]?.text).toBe('如何  定位\n慢查询？');
  });

  it('keeps an explicit interview question about no-result fallback despite a search warning', () => {
    const value = bundle();
    const normalized = normalizeCommunityResearchBundle({
      value: {
        ...value,
        experiences: [
          {
            ...value.experiences[0],
            questions: [
              {
                text: 'RAG 没有找到来源或结果时，如何设计降级策略？',
                answerExcerpt: null,
                topics: ['RAG'],
              },
            ],
          },
        ],
        warnings: ['另一个来源未能检索到相关内容。'],
      },
      brief,
      expectedFingerprint: researchRequestFingerprint(brief),
    });

    expect(normalized.experiences[0]?.questions[0]?.text).toContain('如何设计降级策略？');
  });
});
