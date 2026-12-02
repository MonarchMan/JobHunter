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

const sourceUrl = 'https://www.nowcoder.com/discuss/123456';
const question = 'SFT 训练不稳定时如何排查和优化？';
const retrievedAt = '2026-09-29T08:00:00.000Z';

/** 构造配置模型输出的标准研究包。 */
function researchBundle(
  questionText = question,
  answerExcerpt: string | null = null,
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
        questions: [{ text: questionText, answerExcerpt, topics: ['SFT'] }],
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
  const bodyText = `面试问题：${text}`;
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
  maximumQuestionsPerSource: 30,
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
  it('证据充分时一次交付，通过浏览器记录核对来源', async () => {
    const { result, bundle, closeCount, requests } = await executeResearch([
      { bundle: researchBundle(), followUp: null },
    ]);
    expect(closeCount).toBe(1);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.tools).toEqual([]);
    expect(JSON.stringify(requests[0]?.input)).toContain(question);
    expect(bundle).toMatchObject({
      sources: [{ title: '大模型算法面经' }],
      experiences: [{ questions: [{ text: question }] }],
    });
    expect(result.externalSessionId).toMatch(/^018f/);
  });

  it('补搜仅一次并保留最终模型漏掉的首轮有效问题', async () => {
    const next = researchBundle('如何评估算法的泛化能力？');
    const url = 'https://www.nowcoder.com/discuss/987654';
    const amended = {
      ...next,
      sources: next.sources.map((s) => ({ ...s, url })),
      experiences: next.experiences.map((e) => ({ ...e, sourceUrl: url })),
    };
    const { bundle, closeCount, requests } = await executeResearch(
      [{ bundle: researchBundle(), followUp }, { bundle: amended }],
      { url, question: '如何评估算法的泛化能力？' },
    );
    expect(closeCount).toBe(2);
    expect(requests).toHaveLength(2);
    expect(bundle.sources.map((s) => s.url).sort()).toEqual([sourceUrl, url].sort());
    expect(bundle.experiences.flatMap((e) => e.questions.map((q) => q.text)).sort()).toEqual(
      [question, '如何评估算法的泛化能力？'].sort(),
    );
  });

  it('补搜只返回重复页面时直接交付已核验的问题', async () => {
    const { bundle, closeCount, requests } = await executeResearch([
      { bundle: researchBundle(), followUp },
    ]);
    expect(closeCount).toBe(2);
    expect(requests).toHaveLength(1);
    expect(bundle.sources).toHaveLength(1);
    expect(bundle.experiences[0]?.questions).toHaveLength(1);
  });

  it('已核验来源达到简报上限时不再补搜', async () => {
    const { closeCount, requests } = await executeResearch(
      [{ bundle: researchBundle(), followUp }],
      undefined,
      { ...researchInput, collectionPlan: { ...researchInput.collectionPlan, maximumSources: 1 } },
    );
    expect(closeCount).toBe(1);
    expect(requests).toHaveLength(1);
  });

  it('最后提取超预算时交付首轮已通过核验的问题', async () => {
    const { bundle } = await executeResearch(
      [
        { bundle: researchBundle(), followUp },
        new ModelClientError('budget_exceeded', '模拟预算耗尽'),
      ],
      { url: 'https://www.nowcoder.com/discuss/987654', question: '第二页的原文？' },
    );
    expect(bundle.experiences[0]?.questions[0]?.text).toBe(question);
  });

  it('模型要求补搜但页面配额已耗尽时交付首批成果', async () => {
    const { bundle, closeCount, requests } = await executeResearch(
      [{ bundle: researchBundle(), followUp }],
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
        [{ bundle: null, followUp }, { bundle: researchBundle('正文中不存在的问题？') }],
        {
          url: 'https://www.nowcoder.com/discuss/987654',
          question: '第二页的实际原文？',
        },
      ),
    ).rejects.toMatchObject({ category: 'permanent' });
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
});
