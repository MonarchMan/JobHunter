import { assertExamples } from '../../../scripts/test/examples.js';
import { parseId, utcInstant } from '@jobhunter/common/domain';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  AsyncSemaphore,
  AsyncSemaphoreCancelledError,
  HandlerRegistry,
  RetryPolicy,
  sanitizeTaskErrorSummary,
  TaskExecutionError,
  type TaskHandlerContext,
  voidTaskOutputSchema,
} from '@jobhunter/common/tasks';
import type {
  SyncScoringProgress,
  SyncScoringStage,
} from '@jobhunter/recruitment/contracts/sync-scoring';
import type { JobSyncResult, JobSyncService } from '@jobhunter/recruitment/sync/job-sync-service';
import { createSourceJobDetailTaskHandler } from '@jobhunter/recruitment/sync/job-detail-handler';
import { createSourceSyncTaskHandler } from '@jobhunter/recruitment/sync/job-sync-handler';

describe('AsyncSemaphore', () => {
  it('同一来源等待期间允许其他来源发送，拥堵解除后仍按实际发送时间限流', async ({ signal }) => {
    vi.useFakeTimers();
    try {
      const network = new AsyncSemaphore(1);
      const source = { key: 'a', requestsPerMinute: 60, burst: 1 };
      const release = Promise.withResolvers<undefined>();
      const busy = network.run(signal, () => release.promise);
      const order: string[] = [];
      const send = (key: string): Promise<number> =>
        network.run(signal, () => Promise.resolve(order.push(key)), { ...source, key });
      const first = send('a');
      const second = send('a');
      await vi.advanceTimersByTimeAsync(2_000);
      release.resolve(undefined);
      await Promise.all([busy, first]);
      await send('b');
      await vi.advanceTimersByTimeAsync(999);
      expect(order).toEqual(['a', 'b']);
      expect(network.activeCount).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      await second;
      expect(order).toEqual(['a', 'b', 'a']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('浏览器与同源 HTTP 按队列先后取得额度，翻页等待不占网络名额', async ({ signal }) => {
    vi.useFakeTimers();
    try {
      const network = new AsyncSemaphore(1);
      const source = { key: 'a', requestsPerMinute: 60, burst: 1 };
      const order: string[] = [];
      await network.run(signal, () => Promise.resolve(order.push('first')), source);
      const http = network.run(signal, () => Promise.resolve(order.push('http')), source);
      const browser = network.run(signal, () => Promise.resolve(order.push('page')), source);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(network.queuedCount).toBe(0);
      await vi.advanceTimersByTimeAsync(999);
      expect(order).toEqual(['first', 'http']);
      expect(network.activeCount).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      await Promise.all([browser, http]);
      expect(order).toEqual(['first', 'http', 'page']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('enforces a FIFO global limit without blocking and releases permits', async ({ signal }) => {
    const semaphore = new AsyncSemaphore(2);
    const started: number[] = [];
    const releases: (() => void)[] = [];
    const operation = (id: number): Promise<number> =>
      semaphore.run(signal, async () => {
        started.push(id);
        await new Promise<void>((resolve) => releases.push(resolve));
        return id;
      });

    const first = operation(1);
    const second = operation(2);
    const third = operation(3);
    await vi.waitFor(() => {
      expect(started).toEqual([1, 2]);
    });
    expect(semaphore.activeCount).toBe(2);
    expect(semaphore.queuedCount).toBe(1);

    releases[0]?.();
    await expect(first).resolves.toBe(1);
    await vi.waitFor(() => {
      expect(started).toEqual([1, 2, 3]);
    });
    releases[1]?.();
    releases[2]?.();
    await expect(Promise.all([second, third])).resolves.toEqual([2, 3]);
    expect(semaphore.activeCount).toBe(0);
    expect(semaphore.queuedCount).toBe(0);
  });

  it('removes a cancelled waiter without consuming a permit', async ({ signal }) => {
    const semaphore = new AsyncSemaphore(1);
    let releaseFirst: (() => void) | undefined;
    const first = semaphore.run(
      signal,
      () =>
        new Promise<void>((resolve) => {
          releaseFirst = resolve;
        }),
    );
    const waiting = new AbortController();
    const source = { key: 'test', requestsPerMinute: 60, burst: 1 };
    const second = semaphore.run(waiting.signal, () => Promise.resolve(), source);
    await vi.waitFor(() => {
      expect(semaphore.queuedCount).toBe(1);
    });

    waiting.abort();
    await expect(second).rejects.toBeInstanceOf(AsyncSemaphoreCancelledError);
    expect(semaphore.queuedCount).toBe(0);
    expect(semaphore.activeCount).toBe(1);
    releaseFirst?.();
    await first;
    // 排队时取消不消耗令牌，下一条请求仍能正常发出。
    await semaphore.run(signal, () => Promise.resolve(), source);
    expect(semaphore.activeCount).toBe(0);
  });
});

/** 每次调用独享取消信号，验证断点的场景再注入保存回调。 */
function taskContext(signal = new AbortController().signal): TaskHandlerContext {
  return {
    signal,
    clock: { now: () => utcInstant(1) },
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    services: {},
  };
}

const sourceId = '018f0000-0000-7000-8000-000000000002';
const runId = parseId('018f0000-0000-7000-8000-000000000003', 'SyncRun');
const manual = { sourceId, trigger: 'manual' } as const;

/** 已结束的同步，无论成功或失败都包含已入库职位和统计。 */
type CompletedSync = Extract<JobSyncResult, { kind: 'completed' }>;

/** 构造完整的发现结果，默认成功且无变更。 */
function completedSyncResult(overrides: Partial<CompletedSync> = {}): CompletedSync {
  return {
    kind: 'completed',
    runId,
    status: 'succeeded',
    coverage: 'complete',
    stats: {
      discovered: 0,
      created: 0,
      unchanged: 0,
      revised: 0,
      restored: 0,
      staled: 0,
      closed: 0,
      isolated: 0,
      skippedNonDomestic: 0,
      skippedUnknownRegion: 0,
      skippedOutOfScope: 0,
      skippedMissingOfficialBody: 0,
      followupEnqueued: 0,
    },
    errorCategory: null,
    errorSummary: null,
    scorableJobIds: [],
    ...overrides,
  };
}

/** 默认返回两个待评分职位，可单独指定同步结果。 */
function discover(
  result = completedSyncResult({ scorableJobIds: ['job-a', 'job-b'] }),
): ReturnType<typeof vi.fn<JobSyncService['run']>> {
  return vi.fn<JobSyncService['run']>().mockResolvedValue(result);
}

/** 评分只返回本次逐项进度，输入仍由任务处理器组织。 */
function scoringResult(
  items: SyncScoringProgress['items'],
  degraded = 0,
): { run: ReturnType<typeof vi.fn<SyncScoringStage['run']>> } {
  return {
    run: vi
      .fn<SyncScoringStage['run']>()
      .mockResolvedValue({ kind: 'completed', progress: { items, degraded } }),
  };
}

describe('source.sync handler', () => {
  it('validates payloads and delegates a successful run', async () => {
    const run = discover(completedSyncResult());
    const handler = createSourceSyncTaskHandler({ run });
    const payload = handler.payloadSchema.parse(manual);

    expect(handler.concurrencyKey?.(payload)).toBe(`source-sync:${sourceId}`);
    await expect(handler.execute(taskContext(), payload)).resolves.toEqual({
      runId,
      status: 'succeeded',
      coverage: 'complete',
    });
    expect(run).toHaveBeenCalledOnce();
    expect(() =>
      handler.payloadSchema.parse({ sourceId, trigger: 'manual', extra: true }),
    ).toThrow();
  });

  it('runs aggregated source payloads in order under the same handler', async () => {
    const sourceIds = [
      '018f0000-0000-7000-8000-000000000002',
      '018f0000-0000-7000-8000-000000000004',
    ];
    const runIds = [
      parseId('018f0000-0000-7000-8000-000000000003', 'SyncRun'),
      parseId('018f0000-0000-7000-8000-000000000005', 'SyncRun'),
    ] as const;
    const run = vi
      .fn<JobSyncService['run']>()
      .mockResolvedValueOnce(completedSyncResult())
      .mockResolvedValueOnce(completedSyncResult({ runId: runIds[1] }));
    const handler = createSourceSyncTaskHandler({ run });
    const payload = handler.payloadSchema.parse({ sourceIds, trigger: 'schedule' });
    expect(handler.taskType).toBe('source.sync');
    await expect(handler.execute(taskContext(), payload)).resolves.toEqual({
      runs: sourceIds.map((id, index) => ({
        sourceId: id,
        runId: runIds[index],
        status: 'succeeded',
        coverage: 'complete',
      })),
    });
    expect(run.mock.calls.map(([input]) => input.sourceId)).toEqual(sourceIds);
  });

  it('attempts every aggregate source before retrying the shared task', async () => {
    const sourceIds = [
      '018f0000-0000-7000-8000-000000000012',
      '018f0000-0000-7000-8000-000000000014',
    ];
    const run = vi
      .fn<JobSyncService['run']>()
      .mockRejectedValueOnce(new Error('first source temporarily unavailable'))
      .mockResolvedValueOnce(completedSyncResult());
    const handler = createSourceSyncTaskHandler({ run });
    await expect(
      handler.execute(taskContext(), handler.payloadSchema.parse({ sourceIds, trigger: 'manual' })),
    ).rejects.toThrow('first source temporarily unavailable');
    expect(run.mock.calls.map(([input]) => input.sourceId)).toEqual(sourceIds);
  });

  it.each([
    [
      'classifies a failed synchronization as a permanent task error',
      { status: 'failed', coverage: 'unknown' },
      'permanent',
    ],
    [
      'retries a partial synchronization when coverage diagnostics are temporary',
      {
        status: 'partial',
        coverage: 'partial',
        errorCategory: 'temporary',
        errorSummary: 'Pagination total changed.',
      },
      'network_temporary',
    ],
  ] as const)('%s', async (_, result, category) => {
    const handler = createSourceSyncTaskHandler({ run: discover(completedSyncResult(result)) });
    await expect(handler.execute(taskContext(), manual)).rejects.toMatchObject({ category });
  });

  it('首个来源中途限流后，恢复已入库的千条以上职位，只对并集评分一次', async () => {
    const jobIds = Array.from({ length: 1001 }, (_, i) => 'job-' + String(i));
    const failureCause = new SourceError('rate_limited', 'Please wait', { retryAfterAt: 12345 });
    const run = vi
      .fn<JobSyncService['run']>()
      .mockResolvedValueOnce(
        completedSyncResult({
          status: 'partial',
          coverage: 'partial',
          errorCategory: 'rate_limited',
          failureCause,
          scorableJobIds: jobIds,
        }),
      )
      .mockResolvedValueOnce(
        completedSyncResult({
          runId: parseId('018f0000-0000-7000-8000-000000000005', 'SyncRun'),
          scorableJobIds: ['job-0', 'new'],
        }),
      );
    const expected = [...jobIds, 'new'];
    const scoringStage = scoringResult(
      expected.map((jobId) => ({ jobId, status: 'succeeded', result: null, error: null })),
    );
    const handler = createSourceSyncTaskHandler({ run }, { scoringStage });
    const context = { ...taskContext(), checkpoint: vi.fn() };
    const payload = handler.payloadSchema.parse(manual);
    await expect(handler.execute(context, payload)).rejects.toMatchObject({
      category: 'rate_limited',
      retryAfterAt: 12345,
    });
    expect(scoringStage.run).not.toHaveBeenCalled();
    const saved: unknown = context.checkpoint.mock.lastCall?.[0];
    expect(saved).toEqual({ runs: [], accJobIds: jobIds });
    const retry = handler.payloadSchema.parse(handler.retryPayload?.(payload, saved));
    const result = handler.outputSchema.parse(await handler.execute(context, retry));
    expect(result.scoring?.items).toHaveLength(expected.length);
    expect(scoringStage.run).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ jobIds: expected }),
    );
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('executes scoring stage after discovery and carries its progress in output', async () => {
    const run = discover();
    const checkpoint = vi.fn();
    const scoringStage = scoringResult(
      ['a', 'b'].map((key) => ({
        jobId: 'job-' + key,
        status: 'succeeded',
        result: { matchResultId: 'm-' + key, matchAdviceId: null, degraded: key === 'b' },
        error: null,
      })),
      1,
    );
    const handler = createSourceSyncTaskHandler({ run }, { scoringStage });
    const output = await handler.execute({ ...taskContext(), checkpoint }, manual);
    expect(run).toHaveBeenCalledOnce();
    expect(scoringStage.run).toHaveBeenCalledOnce();
    expect(checkpoint).toHaveBeenCalled();
    expect(output).toMatchObject({
      runId,
      status: 'succeeded',
      coverage: 'complete',
      scoring: { degraded: 1 },
    });
  });

  assertExamples([
    ['network_temporary', true, 'network_temporary', true],
    ['rate_limited', undefined, 'rate_limited', true],
    ['invalid_config', false, 'invalid_config', false],
    ['validation_failed', false, 'validation_failed', false],
    ['permanent', false, 'permanent', false],
    ['network_temporary', false, 'network_temporary', false],
    [undefined, undefined, 'permanent', false],
  ] as const)(
    'preserves scoring failure classification %s',
    async (category, retryable, expectedCategory, expectedRetryable) => {
      const scoringStage = scoringResult([
        { jobId: 'job-a', status: 'succeeded', result: null, error: null },
        {
          jobId: 'job-b',
          status: 'failed',
          result: null,
          error: '评分失败。',
          ...(category ? { errorCategory: category } : {}),
          ...(retryable === undefined ? {} : { retryable }),
        },
      ]);
      const handler = createSourceSyncTaskHandler({ run: discover() }, { scoringStage });
      await expect(handler.execute(taskContext(), manual)).rejects.toMatchObject({
        category: expectedCategory,
        retryable: expectedRetryable,
        safeSummary: '评分 1/2 完成。评分失败。',
      });
    },
  );

  assertExamples([
    ['network_temporary', 'invalid_config'],
    ['invalid_config', 'network_temporary'],
  ] as const)(
    'does not hide permanent failures behind mixed transient failures: %s',
    async (first, second) => {
      const scoringStage = scoringResult(
        [first, second].map((category, index) => ({
          jobId: index === 0 ? 'job-a' : 'job-b',
          status: 'failed',
          result: null,
          errorCategory: category,
          error: category === 'invalid_config' ? '配置失败。' : '网络失败。',
        })),
      );
      const handler = createSourceSyncTaskHandler({ run: discover() }, { scoringStage });
      await expect(handler.execute(taskContext(), manual)).rejects.toMatchObject({
        category: 'invalid_config',
        retryable: false,
        safeSummary: '评分 0/2 完成。配置失败。',
      });
    },
  );

  it('skips completed discovery runs and resumes from checkpoint', async () => {
    const nextSource = '018f0000-0000-7000-8000-000000000014';
    const run = discover(
      completedSyncResult({
        runId: parseId('018f0000-0000-7000-8000-000000000016', 'SyncRun'),
        scorableJobIds: ['job-y'],
      }),
    );
    const scoringStage = scoringResult([]);
    const handler = createSourceSyncTaskHandler({ run }, { scoringStage });
    const resume = {
      runs: [{ sourceId, runId, status: 'succeeded' as const, coverage: 'complete' as const }],
      accJobIds: ['job-x'],
    };
    const output = await handler.execute(taskContext(), {
      sourceIds: [sourceId, nextSource],
      trigger: 'manual',
      resume,
    });
    // 跳过已完成来源，新旧批次的职位都必须参与评分。
    expect(run.mock.calls.map(([input]) => input.sourceId)).toEqual([nextSource]);
    expect(scoringStage.run).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ jobIds: ['job-x', 'job-y'] }),
    );
    expect(output).toMatchObject({
      runs: [
        { sourceId, status: 'succeeded' },
        { sourceId: nextSource, status: 'succeeded' },
      ],
    });
  });
});

describe('HandlerRegistry', () => {
  it('rejects duplicate handlers and classifies output schema failures', async () => {
    const registry = new HandlerRegistry();
    const handler = {
      taskType: 'fixture.task',
      payloadSchema: { parse: (value: unknown) => String(value) },
      outputSchema: {
        parse(value: unknown): string {
          if (typeof value !== 'string') throw new TypeError('Expected string output.');
          return value;
        },
      },
      defaultMaxAttempts: 2,
      leaseDurationMs: 1_000,
      execute: (): Promise<unknown> => Promise.resolve(undefined),
    };
    registry.register(handler);
    expect(() => {
      registry.register(handler);
    }).toThrow(/already registered/);
    await expect(registry.execute('fixture.task', taskContext(), 'payload')).rejects.toMatchObject({
      category: 'validation_failed',
    });
  });

  it('provides a strict void output schema', () => {
    voidTaskOutputSchema.parse(undefined);
    expect(() => {
      voidTaskOutputSchema.parse('unexpected');
    }).toThrow();
  });
});

describe('RetryPolicy', () => {
  it.each([
    ['network_temporary', 3, 5, 1480],
    ['upstream_5xx', 20, 30, 1540],
    ['io_temporary', 1, 3, 1120],
    ['invalid_config', 1, 5, null],
    ['rate_limited', 5, 5, null],
    ['parse_changed', 1, 3, null],
  ] as const)(
    '%s 第 %i 次的指数退避、抖动及上限',
    (category, attemptCount, maxAttempts, availableAt) => {
      const policy = new RetryPolicy(
        { next: () => 1 },
        { baseDelayMs: 100, maximumDelayMs: 450, jitterRatio: 0.2 },
      );
      const input = { category, attemptCount, maxAttempts, now: utcInstant(1000) };
      expect(policy.decide(input)).toEqual({ retry: availableAt !== null, availableAt });
    },
  );
  it('任务可单独覆盖默认重试策略', () => {
    const policy = new RetryPolicy({ next: () => 0.5 });
    expect(
      policy.decide({
        category: 'parse_changed',
        attemptCount: 1,
        maxAttempts: 3,
        now: utcInstant(1),
        retryable: true,
      }).retry,
    ).toBe(true);
  });
  it('redacts credential-shaped text from safe summaries', () => {
    const summary = sanitizeTaskErrorSummary(
      'request failed\nAuthorization Bearer top-secret token=abc password:xyz',
    );
    expect(summary).not.toContain('top-secret');
    expect(summary).not.toContain('abc');
    expect(summary).not.toContain('xyz');
    expect(new TaskExecutionError('parse_changed', summary).safeSummary.length).toBeLessThanOrEqual(
      240,
    );
  });
});

describe('source.job-detail retry diagnostics', () => {
  /** 生成有序详情批次，只有职位标识和批次长度因用例而变。 */
  function detailBatch(
    ...ids: string[]
  ): Parameters<ReturnType<typeof createSourceJobDetailTaskHandler>['execute']>[1] {
    return {
      sourceId: '018f0000-0000-7000-8000-000000000211',
      runId: '01a06074-96ee-7c4e-a89a-7027d4fc9c13',
      items: ids.map((externalJobId) => ({
        listContentHash: 'a'.repeat(64),
        adapterVersion: 'fixture',
        discovered: { externalJobId, sourceUrl: 'https://example.com', raw: {} },
      })),
    };
  }
  it('只继承已完成位置和跳过原因，恢复后不重抓跳过项', async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce('missing_official_body')
      .mockResolvedValueOnce('superseded')
      .mockResolvedValueOnce('closed')
      .mockRejectedValueOnce(new SourceError('access_blocked', '验证请求'))
      .mockResolvedValueOnce('enriched');
    const handler = createSourceJobDetailTaskHandler({ run });
    const payload = handler.payloadSchema.parse(detailBatch('1', '2', '3', '4'));
    const context = { ...taskContext(), checkpoint: vi.fn() };
    await expect(handler.execute(context, payload)).rejects.toMatchObject({
      category: 'access_blocked',
      safeSummary: '验证请求',
    });
    const checkpoint: unknown = context.checkpoint.mock.lastCall?.[0];
    const skipped = [
      { index: 0, reason: 'missing_official_body' },
      { index: 1, reason: 'superseded' },
      { index: 2, reason: 'closed' },
    ];
    const next = handler.payloadSchema.parse(handler.retryPayload?.(payload, checkpoint));
    expect(next).toEqual({ ...payload, completed: [0, 1, 2], skipped });
    expect(handler.manualRetryPayload?.(payload, checkpoint)).toEqual(next);
    expect(await handler.execute(context, next)).toEqual({
      completed: [0, 1, 2, 3],
      skipped,
      failures: [],
    });
    expect(run).toHaveBeenCalledTimes(5);
  });

  it('访问受阻立即停止，取消信号也阻止下一个职位发起请求', async () => {
    const controller = new AbortController();
    const run = vi.fn(() => Promise.reject(new SourceError('access_blocked', '验证请求')));
    const handler = createSourceJobDetailTaskHandler({ run });
    const payload = handler.payloadSchema.parse(detailBatch('1', '2'));
    const context = { ...taskContext(controller.signal), checkpoint: vi.fn() };
    await expect(handler.execute(context, payload)).rejects.toThrow('验证请求');
    expect(context.checkpoint).toHaveBeenCalledWith({
      completed: [],
      failures: [{ index: 0, message: '验证请求' }],
    });
    controller.abort();
    await expect(handler.execute(context, payload)).rejects.toThrow();
    expect(run).toHaveBeenCalledTimes(1);
  });
  it.each([
    [
      'leaves temporary network failures to the shared retry policy',
      'temporary',
      'Tencent detail request timed out.',
      'network_temporary',
      null,
    ],
    [
      'keeps the parse category and diagnostic while marking it retryable',
      'parse_changed',
      'Tencent detail response changed: data.desc is missing.',
      'parse_changed',
      true,
    ],
  ] as const)('%s', async (_, reason, safeSummary, category, retryable) => {
    const handler = createSourceJobDetailTaskHandler({
      run: () => Promise.reject(new SourceError(reason, safeSummary)),
    });
    const payload = handler.payloadSchema.parse(detailBatch('1231829074692139076'));
    await expect(handler.execute(taskContext(), payload)).rejects.toMatchObject({
      category,
      retryable,
      safeSummary,
    });
  });
});

describe('source.sync task errors', () => {
  it('preserves safe preflight diagnostics instead of replacing them with a generic failure', async () => {
    const safeSummary = '请先在个人资料中确认目标岗位，再同步职位。';
    const handler = createSourceSyncTaskHandler({
      run: () => Promise.reject(new SourceError('invalid_config', safeSummary)),
    });
    await expect(handler.execute(taskContext(), manual)).rejects.toMatchObject({
      category: 'invalid_config',
      safeSummary,
    });
  });
});
