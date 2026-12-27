import { assertExamples } from '../../../scripts/test/examples.js';
import { describe, expect, it, vi } from 'vitest';
import { utcInstant } from '@jobhunter/common/domain';
import { TaskExecutionError } from '@jobhunter/common/tasks';
import { createBatchJobScoreTaskHandler } from '../src/application/batch-job-score-handler.js';
import { createManualJobScoreTaskHandler } from '../src/application/manual-job-score-handler.js';
import { createJobAnalysis } from '../src/application/job-analysis.js';
import { createMatchRevisionTaskHandler } from '../src/application/matching-handlers.js';

const first = '018f0000-0000-7000-8000-000000000001';
const second = '018f0000-0000-7000-8000-000000000002';
const profile = '018f0000-0000-7000-8000-000000000003';
const payload = {
  jobRevisionIds: [first, second],
  profileVersionId: profile,
  mode: 'llm' as const,
};

const analysisResult = {
  jobEnrichmentId: null,
  fitScore: 80,
  fitReasons: ['匹配'],
  advice: null,
  agentRunId: null,
};
/** 单条评分与批处理共用真实处理器，只替换外部分析和持久化操作。 */
function scoring(enabled = true): {
  context: typeof context;
  single: ReturnType<typeof createManualJobScoreTaskHandler>;
  analyze: ReturnType<typeof vi.fn>;
  score: ReturnType<typeof vi.fn>;
  storeAdvice: ReturnType<typeof vi.fn>;
} {
  const analyze = vi.fn().mockResolvedValue(analysisResult);
  const score = vi
    .fn()
    .mockResolvedValueOnce({ matchResultId: first })
    .mockResolvedValue({ matchResultId: second });
  const storeAdvice = vi.fn().mockReturnValue(enabled ? 'advice' : null);
  const single = createManualJobScoreTaskHandler({
    analysis: { ...createJobAnalysis({ unavailable: true }), analyze, storeAdvice },
    matching: { ...createMatchRevisionTaskHandler(null), execute: score },
    adviceEnabled: () => enabled,
  });
  return { single, analyze, score, storeAdvice, context: { ...context, checkpoint: vi.fn() } };
}

const context = {
  signal: new AbortController().signal,
  clock: { now: () => utcInstant(1) },
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  services: {},
  checkpoint: vi.fn(),
};

describe('unified job scoring', () => {
  assertExamples(['rules', 'llm'] as const)(
    'freezes %s scoring and advice switches into one analysis call',
    async (mode) => {
      for (const enabled of [false, true]) {
        const { single, analyze } = scoring(enabled);
        if (mode === 'rules') analyze.mockResolvedValue({ ...analysisResult, fitScore: null });
        const ids = { jobRevisionId: first, profileVersionId: profile };
        const output = await single.execute(context, { ...ids, mode });
        expect(analyze).toHaveBeenCalledTimes(1);
        expect(analyze).toHaveBeenCalledWith(context, {
          ...ids,
          score: mode === 'llm',
          advice: enabled,
        });
        expect(output.matchAdviceId).toBe(enabled ? 'advice' : null);
      }
    },
  );
  it('skips model work when all sections are disabled', async () => {
    expect(
      await createJobAnalysis({ unavailable: true }).analyze(context, {
        jobRevisionId: 'job',
        profileVersionId: 'profile',
        score: false,
        advice: false,
      }),
    ).toMatchObject({ fitScore: null, advice: null });
  });
  it('does not publish a score when the unified analysis fails', async () => {
    const { single, analyze, score } = scoring();
    analyze.mockRejectedValue(new Error('analysis failed'));
    await expect(
      single.execute(context, { mode: 'llm', jobRevisionId: first, profileVersionId: profile }),
    ).rejects.toThrow('analysis failed');
    expect(score).not.toHaveBeenCalled();
  });
});

/** 首个职位成功、第二个失败，重试时仅对第二个职位再评分。 */
function batch(
  category: 'network_temporary' | 'validation_failed' = 'validation_failed',
): ReturnType<typeof scoring> & { handler: ReturnType<typeof createBatchJobScoreTaskHandler> } {
  const fixture = scoring();
  fixture.analyze
    .mockResolvedValueOnce(analysisResult)
    .mockRejectedValueOnce(new TaskExecutionError(category, '职位分析失败'));
  return { ...fixture, handler: createBatchJobScoreTaskHandler(fixture.single) };
}

describe('batch scoring checkpoints', () => {
  it('skips successful jobs and retries unified analysis only for failed jobs', async () => {
    const { handler, context, analyze, score, storeAdvice } = batch();
    const error: unknown = await handler.execute(context, payload).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(TaskExecutionError);
    if (!(error instanceof TaskExecutionError)) throw new Error('Expected failure');
    expect(error).toMatchObject({ category: 'validation_failed', retryable: false });
    expect(context.checkpoint).toHaveBeenCalledTimes(2);
    const retry = handler.payloadSchema.parse(handler.retryPayload?.(payload, error.result));
    const result = await handler.execute(context, retry);
    expect(result.items.map((item) => item.status)).toEqual(['succeeded', 'succeeded']);
    expect(analyze).toHaveBeenCalledTimes(3);
    expect(score).toHaveBeenCalledTimes(2);
    expect(storeAdvice).toHaveBeenCalledTimes(2);
  });

  it('keeps temporary item failures retryable', async () => {
    const { handler, context } = batch('network_temporary');
    await expect(handler.execute(context, payload)).rejects.toMatchObject({
      category: 'network_temporary',
      retryable: true,
    });
  });

  it('does not publish old failed items while reprocessing the batch', async () => {
    const { handler, context } = batch();
    await handler
      .execute(context, {
        ...payload,
        progress: {
          items: [{ jobRevisionId: second, status: 'failed', result: null, error: 'stale' }],
        },
      })
      .catch(() => undefined);
    expect(context.checkpoint).toHaveBeenNthCalledWith(1, {
      items: [expect.objectContaining({ jobRevisionId: first, status: 'succeeded' })],
    });
    expect(JSON.stringify(context.checkpoint.mock.calls)).not.toContain('stale');
  });

  it('resumes saved progress after interruption without repeating successful jobs', async () => {
    const { handler, context, analyze } = batch();
    context.checkpoint.mockImplementationOnce(() => {
      throw new Error('simulated worker stop');
    });
    await expect(handler.execute(context, payload)).rejects.toThrow('worker stop');
    const progress: unknown = context.checkpoint.mock.calls[0]?.[0];
    const retry = handler.payloadSchema.parse(handler.retryPayload?.(payload, progress));
    await handler.execute(context, retry).catch(() => undefined);
    expect(analyze).toHaveBeenCalledTimes(2);
  });

  it('does not mark a model failure as completed rules-only scoring', async () => {
    const { handler, context, analyze, score } = batch();
    analyze.mockReset().mockResolvedValue({ ...analysisResult, fitScore: null });
    await expect(handler.execute(context, payload)).rejects.toMatchObject({
      result: {
        items: [
          expect.objectContaining({ status: 'failed' }),
          expect.objectContaining({ status: 'failed' }),
        ],
      },
    });
    expect(score).not.toHaveBeenCalled();
  });
});
