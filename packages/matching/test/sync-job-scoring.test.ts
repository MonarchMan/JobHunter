import { assertExamples } from '../../../scripts/test/examples.js';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { utcInstant } from '@jobhunter/common/domain';
import { TaskExecutionError, type TaskHandlerContext } from '@jobhunter/common/tasks';
import type { SyncScoringStage } from '@jobhunter/recruitment/contracts/sync-scoring';
import { createSyncScoringStage } from '../src/application/sync-job-scoring.js';
import { createManualJobScoreTaskHandler } from '../src/application/manual-job-score-handler.js';
import { createJobAnalysis } from '../src/application/job-analysis.js';
import { createMatchRevisionTaskHandler } from '../src/application/matching-handlers.js';

const jobA = '018f0000-0000-7000-8200-000000000101';
const jobB = '018f0000-0000-7000-8200-000000000102';
const profile = { id: '018f0000-0000-7000-8200-000000000201', name: 'P' };
const version = { id: '018f0000-0000-7000-8200-000000000202', profileId: profile.id };
type StageInput = Parameters<typeof createSyncScoringStage>[0];
type RunOptions = Parameters<SyncScoringStage['run']>[0];

/** 复用单职位处理器的真实契约，仅替换执行部分，观察每次评分与检查点。 */
function stageFixture({
  enabled = true,
  hasProfile = true,
  degraded = false,
  matching,
}: {
  enabled?: boolean;
  hasProfile?: boolean;
  degraded?: boolean;
  matching?: StageInput['matching'];
} = {}): {
  run: (options?: Partial<RunOptions>) => ReturnType<SyncScoringStage['run']>;
  execute: Mock<StageInput['singleScoring']['execute']>;
  checkpoint: Mock<RunOptions['checkpoint']>;
  context: TaskHandlerContext;
} {
  const context: TaskHandlerContext = {
    signal: new AbortController().signal,
    clock: { now: () => utcInstant(1) },
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    services: {},
  };
  const single = createManualJobScoreTaskHandler({
    analysis: createJobAnalysis({ unavailable: true }),
    matching: createMatchRevisionTaskHandler(null),
    adviceEnabled: () => false,
  });
  const execute = vi.fn<typeof single.execute>().mockResolvedValue({
    mode: 'llm',
    matchResultId: 'mr-2',
    matchAdviceId: null,
    modelScoreMissing: degraded,
    agentRunId: null,
  });
  const checkpoint = vi.fn<RunOptions['checkpoint']>();
  const stage = createSyncScoringStage({
    matching:
      matching ??
      ({ getLatestRevisionForJob: () => ({ id: 'rev-1', jobStatus: 'active' }) } as never),
    profiles: {
      listProfiles: () => (hasProfile ? [profile] : []),
      getCurrentVersion: () => (hasProfile ? version : null),
    } as never,
    singleScoring: { ...single, execute },
    automation: {
      readMatchingAutomation: () => ({
        rulesEnabled: enabled,
        modelEnabled: enabled,
        adviceEnabled: false,
      }),
    },
  });
  return {
    execute,
    checkpoint,
    context,
    run: (options) =>
      stage.run({ context, jobIds: [jobA, jobB], previous: null, checkpoint, ...options }),
  };
}

describe('createSyncScoringStage', () => {
  it.each([
    [{ enabled: false }, 'disabled'],
    [{ hasProfile: false }, 'no_profile'],
  ] as const)('skips scoring for %j', async (options, reason) => {
    const { run, execute } = stageFixture(options);
    await expect(run()).resolves.toEqual({ kind: 'skipped', reason });
    expect(execute).not.toHaveBeenCalled();
  });
  it('scores each job serially and reports degraded count', async () => {
    const { run, execute, checkpoint } = stageFixture({ degraded: true });
    await expect(run()).resolves.toMatchObject({
      kind: 'completed',
      progress: { degraded: 2, items: [{ jobId: jobA }, { jobId: jobB }] },
    });
    expect(checkpoint).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[0]?.[1]).toMatchObject({ requireModelScore: false, mode: 'llm' });
  });
  it('resumes by skipping previously succeeded items', async () => {
    const { run, execute } = stageFixture();
    const prior = {
      jobId: jobA,
      status: 'succeeded' as const,
      result: { matchResultId: 'mr-1', matchAdviceId: null, degraded: false },
      error: null,
    };
    await expect(run({ previous: { items: [prior], degraded: 0 } })).resolves.toMatchObject({
      kind: 'completed',
      progress: { items: [prior, { jobId: jobB, result: { matchResultId: 'mr-2' } }] },
    });
    expect(execute).toHaveBeenCalledTimes(1);
  });
  it('marks missing revision or closed job as failed and continues', async () => {
    const { run, execute } = stageFixture({
      matching: {
        getLatestRevisionForJob: (id: string) =>
          id === jobA ? { id: 'rev-x', jobStatus: 'closed' } : null,
      } as never,
    });
    await expect(run()).resolves.toMatchObject({
      kind: 'completed',
      progress: { items: [{ status: 'failed' }, { status: 'failed' }] },
    });
    expect(execute).not.toHaveBeenCalled();
  });

  assertExamples([
    new TaskExecutionError('invalid_config', 'model configuration', { retryable: false }),
    new TaskExecutionError('network_temporary', 'network temporarily unavailable'),
    Object.assign(new Error('no such column: sensitive_column'), { code: 'SQLITE_ERROR' }),
    new Error('internal fixture failure'),
  ])('preserves item classification and retry policy: %s', async (failure) => {
    const { run, execute, context } = stageFixture();
    execute.mockRejectedValue(failure);
    const errorLog = vi.fn<TaskHandlerContext['logger']['error']>();
    const outcome = await run({
      context: { ...context, logger: { ...context.logger, error: errorLog } },
      jobIds: [jobA],
    });
    if (outcome.kind !== 'completed') throw new Error('Missing progress');
    const item = outcome.progress.items[0];
    expect(item).toMatchObject({
      status: 'failed',
      errorCategory:
        failure instanceof TaskExecutionError
          ? failure.category
          : 'code' in failure
            ? 'invalid_config'
            : 'permanent',
      retryable: failure instanceof TaskExecutionError && failure.category === 'network_temporary',
    });
    expect(JSON.stringify(item)).not.toContain('sensitive_column');
    expect(errorLog).toHaveBeenCalledTimes(1);
    const [event, fields] = errorLog.mock.calls[0] ?? [];
    expect(event).toBe('matching.score_item_failed');
    expect(fields?.jobId).toBe(jobA);
    expect(fields?.error).toMatchObject({
      cause: failure instanceof TaskExecutionError ? failure.cause : failure,
    });
  });

  it('throws cancelled with progress when signal aborts mid-stage', async () => {
    const controller = new AbortController();
    const { run, context } = stageFixture();
    await expect(
      run({
        context: { ...context, signal: controller.signal },
        checkpoint: () => {
          controller.abort();
        },
      }),
    ).rejects.toBeInstanceOf(TaskExecutionError);
  });
});
