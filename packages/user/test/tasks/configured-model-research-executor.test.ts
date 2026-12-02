import { AgentRunner, ModelClientError } from '@jobhunter/common/agent';
import type { ModelRequest } from '@jobhunter/common/agent';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { SqliteAgentRunStore } from '@jobhunter/common/persistence/agent-runs';
import type { CommunityResearchBundle } from '@jobhunter/user/domain';
import { FakeModelClient } from '@jobhunter/common/models';
import type { ExternalResearchInput, ExternalResearchOutput } from '@jobhunter/user/ports/index';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  finalizeBrowserResearchBundle,
  type BrowserResearchTraceEntry,
} from '@jobhunter/user/tasks/research-browser-evidence';
import { ConfiguredModelResearchExecutor } from '@jobhunter/user/tasks/configured-model-research-executor';
import type { ResearchBrowserGateway } from '@jobhunter/user/tasks/research-browser-gateway';
import { researchBrief } from '../fixtures/research-brief.js';
import type { ResearchReview } from '@jobhunter/user/tasks/configured-research-context';

const sourceUrl = 'https://www.nowcoder.com/discuss/123456';
const question = 'SFT 训练不稳定时如何排查和优化？';
const retrievedAt = '2026-09-29T08:00:00.000Z';

/** 构造配置模型输出的标准研究包。 */
function researchBundle(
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

/** 构造本次采集的瞬时来源与正文回溯记录。 */
function researchTrace(bodyText = `面试问题：${question}`): readonly BrowserResearchTraceEntry[] {
  return [
    {
      tool: 'open',
      ok: true,
      finalUrl: sourceUrl,
      title: '大模型算法面经',
      retrievedAt,
    },
    {
      tool: 'readPage',
      ok: true,
      finalUrl: sourceUrl,
      title: '大模型算法面经',
      retrievedAt,
      bodyText,
    },
  ];
}

/** 构造包含可逐字回溯问题的受限浏览器测试替身。 */
function gateway(onClose: () => void, url = sourceUrl, text = question): ResearchBrowserGateway {
  const bodyText = `${url === sourceUrl ? '首轮文章附注' : '补搜文章附注'}\n面试问题：${text}`;
  return {
    url: 'http://127.0.0.1:43210/mcp',
    bearerToken: 'fixture-token',
    collectPages: () =>
      Promise.resolve([
        {
          query: '大模型算法 面经',
          searchRank: 1,
          finalUrl: url,
          title: '大模型算法面经',
          retrievedAt,
          bodyText,
          bodySha256: 'a'.repeat(64),
          bodyLength: bodyText.length,
        },
      ]),
    readTrace: () =>
      researchTrace(bodyText).map((entry, index) => ({
        ...entry,
        finalUrl: url,
        sequence: index + 1,
        occurredAt: retrievedAt,
      })),
    close: () => {
      onClose();
      return Promise.resolve();
    },
  };
}

const researchInput: ExternalResearchInput = {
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

/** 在独立的临时账本中执行完整研究流程；两轮只使用内存响应和合成网页。 */
async function executeResearch(
  outputs: readonly unknown[],
  secondPage?: { url: string; question: string },
  input = researchInput,
): Promise<{
  result: ExternalResearchOutput;
  bundle: CommunityResearchBundle;
  closeCount: number;
  requests: readonly ModelRequest[];
}> {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'jobhunter-configured-research-test-'));
  const database = openSqliteDatabase({ dataRoot });
  let sequence = 0;
  let closeCount = 0;
  const model = new FakeModelClient(
    outputs.map((output) =>
      output instanceof ModelClientError
        ? output
        : {
            kind: 'output' as const,
            output,
            usage: { inputTokens: 100, outputTokens: 50, estimatedCostMicros: 10 },
          },
    ),
  );
  const runner = new AgentRunner({
    store: new SqliteAgentRunStore(database.client),
    model,
    createId: () => `018f0000-0000-7000-8000-${String(++sequence).padStart(12, '0')}`,
    now: () => Date.parse(retrievedAt),
  });
  const executor = new ConfiguredModelResearchExecutor(runner, {
    startBrowserGateway: () => {
      const page = closeCount ? secondPage : undefined;
      return Promise.resolve(gateway(() => (closeCount += 1), page?.url, page?.question));
    },
  });

  try {
    const result = await executor.execute(input, new AbortController().signal);

    return {
      result,
      bundle: JSON.parse(result.bundleText) as CommunityResearchBundle,
      closeCount,
      requests: model.requests,
    };
  } finally {
    database.close();
    await rm(dataRoot, { recursive: true, force: true });
  }
}

describe('ConfiguredModelResearchExecutor', () => {
  const followUp = { gap: '缺少实习阶段的问题', query: '大模型算法 暑期实习 一面' };
  /** 模型仅提供从本轮文章中提取的业务内容。 */
  function extracted(text = question, sourceId = 1): ResearchReview {
    return {
      experiences: [
        {
          company: null,
          role: '大模型算法',
          stage: null,
          occurredAt: null,
          sourceId,
          questions: [{ text, answerExcerpt: null, topics: ['SFT'] }],
        },
      ],
      warnings: [],
      followUp: null,
    };
  }
  it('证据充分时一次交付，通过浏览器记录核对来源', async () => {
    const startedAt = Date.now();
    const { result, bundle, closeCount, requests } = await executeResearch([extracted()]);
    expect(closeCount).toBe(1);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.tools).toEqual([]);
    expect(requests[0]?.outputJsonSchema).toMatchObject({
      properties: { experiences: { items: { properties: { questions: { maxItems: 50 } } } } },
    });
    expect(requests[0]?.input).toEqual({
      brief: researchBrief,
      canSupplement: true,
      remainingSources: 2,
      searchedQueries: [],
      acceptedQuestions: [],
      pages: [
        { sourceId: 1, title: '大模型算法面经', bodyText: `首轮文章附注\n面试问题：${question}` },
      ],
    });
    expect(bundle).toMatchObject({
      requestFingerprint: researchInput.requestFingerprint,
      sources: [{ title: '大模型算法面经', url: sourceUrl, retrievedAt }],
      experiences: [{ questions: [{ text: question }] }],
    });
    expect(Date.parse(bundle.generatedAt)).toBeGreaterThanOrEqual(startedAt);
    expect(Date.parse(bundle.generatedAt)).toBeLessThanOrEqual(Date.now());
    expect(result.externalSessionId).toMatch(/^018f/);
  });

  it('补搜仅一次并保留最终模型漏掉的首轮有效问题', async () => {
    const url = 'https://www.nowcoder.com/discuss/987654';
    const { bundle, closeCount, requests } = await executeResearch(
      [{ ...extracted(), followUp }, extracted('如何评估算法的泛化能力？')],
      { url, question: '如何评估算法的泛化能力？' },
    );
    expect(closeCount).toBe(2);
    expect(requests).toHaveLength(2);
    expect(requests[1]?.systemPrompt).toBe(requests[0]?.systemPrompt);
    expect(requests[1]?.input).toMatchObject({
      canSupplement: false,
      remainingSources: 1,
      acceptedQuestions: [question],
      pages: [{ sourceId: 1, bodyText: '补搜文章附注\n面试问题：如何评估算法的泛化能力？' }],
    });
    expect(JSON.stringify(requests[1]?.input)).not.toContain('首轮文章附注');
    expect(bundle.sources.map((s) => s.url).sort()).toEqual([sourceUrl, url].sort());
    expect(bundle.experiences.flatMap((e) => e.questions.map((q) => q.text)).sort()).toEqual(
      [question, '如何评估算法的泛化能力？'].sort(),
    );
  });

  it('补搜只返回重复页面时直接交付已核验的问题', async () => {
    const { bundle, closeCount, requests } = await executeResearch([{ ...extracted(), followUp }]);
    expect(closeCount).toBe(2);
    expect(requests).toHaveLength(1);
    expect(bundle.sources).toHaveLength(1);
    expect(bundle.experiences[0]?.questions).toHaveLength(1);
  });

  it('已核验来源达到简报上限时不再补搜', async () => {
    const { closeCount, requests } = await executeResearch(
      [{ ...extracted(), followUp }],
      undefined,
      {
        ...researchInput,
        brief: { ...researchBrief, maxSources: 1 },
        collectionPlan: { ...researchInput.collectionPlan, maximumSources: 1 },
      },
    );
    expect(closeCount).toBe(1);
    expect(requests).toHaveLength(1);
  });

  it('最后提取超预算时交付首轮已通过核验的问题', async () => {
    const { bundle } = await executeResearch(
      [{ ...extracted(), followUp }, new ModelClientError('budget_exceeded', '模拟预算耗尽')],
      { url: 'https://www.nowcoder.com/discuss/987654', question: '第二页的原文？' },
    );
    expect(bundle.experiences[0]?.questions[0]?.text).toBe(question);
  });

  it('模型要求补搜但页面配额已耗尽时交付首批成果', async () => {
    const { bundle, closeCount, requests } = await executeResearch(
      [{ ...extracted(), followUp }],
      undefined,
      { ...researchInput, browserPolicy: { ...researchInput.browserPolicy, maximumPages: 1 } },
    );
    expect(requests[0]?.input).toMatchObject({ canSupplement: false });
    expect(closeCount).toBe(1);
    expect(bundle.experiences[0]?.questions[0]?.text).toBe(question);
  });

  it('两轮均未产出可核验题目时拒绝交付', async () => {
    await expect(
      executeResearch(
        [{ experiences: [], warnings: [], followUp }, extracted('正文中不存在的问题？')],
        {
          url: 'https://www.nowcoder.com/discuss/987654',
          question: '第二页的实际原文？',
        },
      ),
    ).rejects.toMatchObject({ category: 'permanent' });
  });

  it('拒绝引用本批次不存在的页号', async () => {
    await expect(executeResearch([extracted(question, 2)])).rejects.toMatchObject({
      category: 'permanent',
    });
  });

  it('拒绝无法从本次页面正文逐字回溯的问题', () => {
    expect(() =>
      finalizeBrowserResearchBundle(
        JSON.stringify(researchBundle('解释 PPO clipped objective 的推导。')),
        researchTrace(),
      ),
    ).toThrow('Browser research result has no interview questions backed by this browser trace.');
  });

  it('清空无法从本次页面正文证明的答案摘录', () => {
    const finalized = JSON.parse(
      finalizeBrowserResearchBundle(
        JSON.stringify(researchBundle(question, '这是模型自行补写的答案。')),
        researchTrace(),
      ),
    ) as {
      readonly experiences: readonly {
        readonly questions: readonly { readonly answerExcerpt: string | null }[];
      }[];
      readonly warnings: readonly string[];
    };
    expect(finalized.experiences[0]?.questions[0]?.answerExcerpt).toBeNull();
    expect(finalized.warnings).toContainEqual(expect.stringContaining('清空 1 个'));
  });

  it('逐字核验不能将标点或全角字符变体视作原文引述', () => {
    const trace = researchTrace(`${question}\n答案：ＡＢ实验。`);
    expect(() =>
      finalizeBrowserResearchBundle(
        JSON.stringify(researchBundle(question.replace('？', '?'))),
        trace,
      ),
    ).toThrow(/no interview questions/);
    const verified = JSON.parse(
      finalizeBrowserResearchBundle(JSON.stringify(researchBundle(question, 'AB实验。')), trace),
    ) as CommunityResearchBundle;
    expect(verified.experiences[0]?.questions[0]).toMatchObject({
      text: question,
      answerExcerpt: null,
    });
  });

  it('标签保留题干中的技术名词，不把速度问题限定为推理', () => {
    const text = 'lora 一定比 sft 快吗？';
    const bundle = researchBundle(text, null, ['LoRA', 'SFT', '推理加速']);
    const verified = JSON.parse(
      finalizeBrowserResearchBundle(JSON.stringify(bundle), researchTrace(text)),
    ) as CommunityResearchBundle;
    expect(verified.experiences[0]?.questions[0]?.topics).toEqual(['LoRA', 'SFT']);
  });

  it('仅有排版空白差异时把题干与答案还原为同源正文的连续引文', () => {
    const original = '🤖如何用 KV\u00a0Cache  优化\n推理？';
    const answer = '在\t显存中保留Ｋ和Ｖ。';
    const body = `标题\n${original}\n答案：${answer}`;
    const verified = JSON.parse(
      finalizeBrowserResearchBundle(
        JSON.stringify(researchBundle('🤖 如 何用KVCache优化推理？', '在显存中保留 Ｋ 和 Ｖ。')),
        researchTrace(body),
      ),
    ) as CommunityResearchBundle;
    expect(verified.experiences[0]?.questions[0]).toMatchObject({
      text: original,
      answerExcerpt: answer,
    });
    expect(verified.warnings).toEqual([]);
  });

  it('优先接受逐字命中的读取记录，多处只差排版时使用首段原文', () => {
    const text = 'KVCache 如何优化？';
    const variants = researchTrace('KV Cache 如何优化？\nKV  Cache 如何优化？');
    const exact = JSON.parse(
      finalizeBrowserResearchBundle(JSON.stringify(researchBundle(text)), [
        ...variants,
        ...researchTrace(text),
      ]),
    ) as CommunityResearchBundle;
    expect(exact.experiences[0]?.questions[0]?.text).toBe(text);
    const restored = JSON.parse(
      finalizeBrowserResearchBundle(JSON.stringify(researchBundle(text)), variants),
    ) as CommunityResearchBundle;
    expect(restored.experiences[0]?.questions[0]?.text).toBe('KV Cache 如何优化？');
  });

  it('不得拼接读取记录、跳过编号或改动非空白字符', () => {
    const records = [...researchTrace('如何使用'), ...researchTrace('KV Cache？')];
    const otherSource = researchTrace('如何使用 KV Cache？').map((entry) => ({
      ...entry,
      finalUrl: 'https://www.nowcoder.com/discuss/987654',
    }));
    for (const [text, trace] of [
      ['如何使用KVCache？', [...records, ...otherSource]],
      ['缓存原理索引一致性？', researchTrace('缓存原理\n2. 索引一致性？')],
      ['如何使用kvCache？', researchTrace('如何使用 KV Cache？')],
      ['如何缓存索引？', researchTrace('如何索引缓存？')],
    ] as const) {
      expect(() =>
        finalizeBrowserResearchBundle(JSON.stringify(researchBundle(text)), trace),
      ).toThrow(/no interview questions/);
    }
  });

  it('恢复后的原文超过字段上限时丢弃题干或清空答案', () => {
    const answer = `甲${' '.repeat(500)}乙`;
    const longQuestion = `用${' '.repeat(2_000)}途？`;
    const trace = researchTrace(`${question}\n${longQuestion}\n${answer}`);
    expect(() =>
      finalizeBrowserResearchBundle(JSON.stringify(researchBundle('用途？')), trace),
    ).toThrow(/no interview questions/);
    const verified = JSON.parse(
      finalizeBrowserResearchBundle(JSON.stringify(researchBundle(question, '甲乙')), trace),
    ) as CommunityResearchBundle;
    expect(verified.experiences[0]?.questions[0]?.answerExcerpt).toBeNull();
    expect(verified.warnings).toContainEqual(expect.stringContaining('清空 1 个'));
  });
});
