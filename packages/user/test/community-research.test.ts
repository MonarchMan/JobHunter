import { researchBrief } from './fixtures/research-brief.js';
import {
  communityResearchSchemaVersion,
  normalizePublicResearchUrl,
  communityQuestionFingerprint,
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
  ...researchBrief,
  targetRoles: ['后端工程师'],
  maxQuestionsPerSource: 2,
  allowedDomains: ['nowcoder.com'],
  blockedDomains: ['ads.nowcoder.com'],
};

const fingerprint = researchRequestFingerprint(brief);
/** 单一来源和重复问题构成基准样本，异常场景只替换待验证的字段。 */
const sample: CommunityResearchBundle = {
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
const source = sample.sources[0];
const article = sample.experiences[0];
if (!source || !article) throw new Error('Missing interview sample');
/** 仅向真实校验入口提交待验证的结果。 */
function normalize(value: unknown): CommunityResearchBundle {
  return normalizeCommunityResearchBundle({ value, brief, expectedFingerprint: fingerprint });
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
    const question = { ...article.questions[0], evidenceExcerpt: '不应进入本地存储的正文。' };
    expect(() =>
      normalize({ ...sample, experiences: [{ ...article, questions: [question] }] }),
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
    const experience = { ...sample.experiences[0], questions };
    const deliverySchema = z.fromJSONSchema(communityResearchJsonSchema());
    expect(deliverySchema.safeParse({ ...sample, experiences: [experience] }).success).toBe(true);
    const extraQuestion = { text: '如何恢复数据库副本？', answerExcerpt: null, topics: [] };
    expect(
      deliverySchema.safeParse({
        ...sample,
        experiences: [{ ...experience, questions: [...questions, extraQuestion] }],
      }).success,
    ).toBe(false);
    function importQuestions(
      frozenBrief: ExperienceResearchBrief,
      experiences: unknown[],
    ): CommunityResearchBundle {
      const fingerprint = researchRequestFingerprint(frozenBrief);
      return normalizeCommunityResearchBundle({
        value: { ...sample, requestFingerprint: fingerprint, experiences },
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
    const normalized = normalize(sample);

    expect(normalized.sources[0]?.url).toBe('https://nowcoder.com/interview/1');
    expect(normalized.experiences[0]?.questions).toEqual([
      expect.objectContaining({
        text: '如何  定位\n慢查询？',
        answerExcerpt: '原文只提到了执行计划。',
        topics: ['数据库'],
      }),
    ]);
  });

  it('rejects fingerprints and source domains outside the request', () => {
    expect(() => normalize({ ...sample, requestFingerprint: '0'.repeat(64) })).toThrow(
      /fingerprint/u,
    );
    const url = 'https://outside.acme.dev/interview/1';
    expect(() =>
      normalize({
        ...sample,
        sources: [{ ...source, url }],
        experiences: [{ ...article, sourceUrl: url }],
      }),
    ).toThrow(/allowed domains/u);
  });

  it.each([
    [
      'Live web search is unavailable',
      'Unable to retrieve any interview reports or results.',
      'Web browsing is disabled, so this is placeholder data.',
    ],
    ['当前环境不支持联网检索', '未能检索到可核验的公开面经', '无可用研究结果。'],
  ])('rejects placeholder results: %s', (title, text, warning) => {
    const question = { text, answerExcerpt: null, topics: [] };
    expect(() =>
      normalize({
        ...sample,
        sources: [{ ...source, title }],
        experiences: [{ ...article, questions: [question] }],
        warnings: [warning],
      }),
    ).toThrow(/no verifiable interview findings/u);
  });

  it.each([
    ['如何  定位\n慢查询？', 'Unable to retrieve one additional interview source.'],
    ['RAG 没有找到来源或结果时，如何设计降级策略？', '另一个来源未能检索到相关内容。'],
  ])('keeps real findings despite retrieval warnings: %s', (text, warning) => {
    const question = { text, answerExcerpt: null, topics: [] };
    const result = normalize({
      ...sample,
      experiences: [{ ...article, questions: [question] }],
      warnings: [warning],
    });
    expect(result.experiences[0]?.questions[0]?.text).toBe(text);
  });
});

describe('community interview research', () => {
  const policy = {
    ...brief,
    targetRoles: ['后端工程师', '平台工程师'],
    dateFrom: '2025-01-01',
    dateTo: '2026-08-30',
    allowedDomains: ['nowcoder.com', 'interview.nowcoder.com'],
  };
  it('builds a stable request fingerprint for set-like filters', () => {
    const first = researchRequestFingerprint(policy);
    const reordered = researchRequestFingerprint({
      ...policy,
      targetRoles: [' 平台工程师 ', '后端工程师', '后端工程师'],
      allowedDomains: ['INTERVIEW.NOWCODER.COM.', 'Nowcoder.com'],
    });

    expect(reordered).toBe(first);
    expect(first).toMatch(/^[0-9a-f]{64}$/u);
  });

  it('rejects contradictory date and domain policies', () => {
    expect(() =>
      experienceResearchBriefSchema.parse({
        ...policy,
        dateFrom: '2026-08-31',
        dateTo: '2026-08-30',
      }),
    ).toThrow();
    expect(() =>
      experienceResearchBriefSchema.parse({
        ...policy,
        blockedDomains: ['NOWCODER.COM'],
      }),
    ).toThrow();
    expect(() =>
      experienceResearchBriefSchema.parse({
        ...policy,
        allowedDomains: ['https://example.com/path'],
      }),
    ).toThrow(/domain is invalid/u);
  });

  it('canonicalizes public URLs and rejects local or credential-bearing sources', () => {
    expect(normalizePublicResearchUrl('https://Nowcoder.com/posts/1?q=java#answer')).toBe(
      'https://nowcoder.com/posts/1?q=java',
    );
    for (const url of ['https://token@example.com/private', 'file:///etc/passwd']) {
      expect(() => normalizePublicResearchUrl(url)).toThrow(/public HTTP URL/u);
    }
  });

  it.each([
    'http://127.0.0.1/private',
    'http://[::1]/private',
    'http://[::ffff:127.0.0.1]/private',
    'https://placeholder.invalid/result',
    'https://research.example/result',
    'https://research.test/result',
    'https://example.com/result',
    'https://subdomain.example.org/result',
  ])('rejects non-public source URL %s', (url) => {
    expect(() => normalizePublicResearchUrl(url)).toThrow(/publicly addressable/u);
  });

  it('deduplicates semantically identical question whitespace', () => {
    expect(communityQuestionFingerprint('如何  定位\n慢查询？')).toBe(
      communityQuestionFingerprint('如何 定位 慢查询?'),
    );
  });
});
