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
  voidTaskOutputSchema,
} from '@jobhunter/common/tasks';
import { createSourceJobDetailTaskHandler } from '@jobhunter/recruitment/sync/job-detail-handler';
import { createSourceSyncTaskHandler } from '@jobhunter/recruitment/sync/job-sync-handler';

describe('AsyncSemaphore', () => {
  it('同一来源等待期间允许其他来源发送，拥堵解除后仍按实际发送时间限流', async () => {
    vi.useFakeTimers();
    try {
      const network = new AsyncSemaphore(1);
      const signal = new AbortController().signal;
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

  it('满载时同源浏览器可以翻页，排队的 HTTP 请求不会抢用翻页额度', async () => {
    vi.useFakeTimers();
    try {
      const network = new AsyncSemaphore(1);
      const signal = new AbortController().signal;
      const source = { key: 'a', requestsPerMinute: 60, burst: 1 };
      const turn = Promise.withResolvers<undefined>();
      const order: string[] = [];
      const browser = network.run(
        signal,
        async () => {
          await turn.promise;
          await network.beforeSourceRequest(source.key, source, signal);
          order.push('page');
        },
        source,
      );
      const http = network.run(signal, () => Promise.resolve(order.push('http')), source);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(network.queuedCount).toBe(1);
      turn.resolve(undefined);
      await vi.advanceTimersByTimeAsync(999);
      expect(order).toEqual(['page']);
      expect(network.activeCount).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      await Promise.all([browser, http]);
      expect(order).toEqual(['page', 'http']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('enforces a FIFO global limit without blocking and releases permits', async () => {
    const semaphore = new AsyncSemaphore(2);
    const started: number[] = [];
    const releases: (() => void)[] = [];
    const operation = (id: number): Promise<number> =>
      semaphore.run(new AbortController().signal, async () => {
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

  it('removes a cancelled waiter without consuming a permit', async () => {
    const semaphore = new AsyncSemaphore(1);
    let releaseFirst: (() => void) | undefined;
    const first = semaphore.run(
      new AbortController().signal,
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
    await semaphore.run(new AbortController().signal, () => Promise.resolve(), source);
    expect(semaphore.activeCount).toBe(0);
  });
});

const silentLogger = {
  info(event: string): void {
    void event;
  },
  warn(event: string): void {
    void event;
  },
  error(event: string): void {
    void event;
  },
};

/** 构造同步结果桩：补齐 completed 变体的全部字段，调用方按场景覆盖。 */
function completedSyncResult(overrides: {
  readonly runId: string;
  readonly status: 'succeeded' | 'partial' | 'failed' | 'cancelled';
  readonly coverage: 'complete' | 'partial' | 'unknown';
  readonly errorCategory?: string | null;
  readonly errorSummary?: string | null;
  readonly failureCause?: unknown;
  readonly scorableJobIds?: readonly string[];
}): unknown {
  return {
    kind: 'completed',
    runId: overrides.runId,
    status: overrides.status,
    coverage: overrides.coverage,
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
      followupEnqueued: 0,
    },
    errorCategory: overrides.errorCategory ?? null,
    errorSummary: overrides.errorSummary ?? null,
    scorableJobIds: overrides.scorableJobIds ?? [],
    ...(overrides.failureCause === undefined ? {} : { failureCause: overrides.failureCause }),
  };
}

describe('source.sync handler', () => {
  it('validates payloads and delegates a successful run', async () => {
    const sourceId = '018f0000-0000-7000-8000-000000000002';
    const runId = parseId('018f0000-0000-7000-8000-000000000003', 'SyncRun');
    const run = vi.fn(() =>
      Promise.resolve(
        completedSyncResult({ runId, status: 'succeeded', coverage: 'complete' }) as never,
      ),
    );
    const handler = createSourceSyncTaskHandler({ run });
    const payload = handler.payloadSchema.parse({ sourceId, trigger: 'manual' });

    expect(handler.concurrencyKey?.(payload)).toBe(`source-sync:${sourceId}`);
    await expect(
      handler.execute(
        {
          signal: new AbortController().signal,
          clock: { now: () => utcInstant(1) },
          logger: silentLogger,
          services: {},
        },
        payload,
      ),
    ).resolves.toEqual({ runId, status: 'succeeded', coverage: 'complete' });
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
    ];
    const run = vi.fn(({ sourceId }: { readonly sourceId: string }) => {
      const index = sourceIds.indexOf(sourceId);
      const runId = runIds[index];
      if (!runId) throw new Error('Unexpected source identity in test.');
      return Promise.resolve(
        completedSyncResult({ runId, status: 'succeeded', coverage: 'complete' }) as never,
      );
    });
    const handler = createSourceSyncTaskHandler({ run });
    const payload = handler.payloadSchema.parse({ sourceIds, trigger: 'schedule' });
    expect(handler.taskType).toBe('source.sync');
    await expect(
      handler.execute(
        {
          signal: new AbortController().signal,
          clock: { now: () => utcInstant(1) },
          logger: silentLogger,
          services: {},
        },
        payload,
      ),
    ).resolves.toEqual({
      runs: sourceIds.map((sourceId, index) => ({
        sourceId,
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
    const run = vi.fn(({ sourceId }: { readonly sourceId: string }) =>
      sourceId === sourceIds[0]
        ? Promise.reject(new Error('first source temporarily unavailable'))
        : Promise.resolve(
            completedSyncResult({
              runId: parseId('018f0000-0000-7000-8000-000000000015', 'SyncRun'),
              status: 'succeeded',
              coverage: 'complete',
            }) as never,
          ),
    );
    const handler = createSourceSyncTaskHandler({ run });
    await expect(
      handler.execute(
        {
          signal: new AbortController().signal,
          clock: { now: () => utcInstant(1) },
          logger: silentLogger,
          services: {},
        },
        handler.payloadSchema.parse({ sourceIds, trigger: 'manual' }),
      ),
    ).rejects.toThrow('first source temporarily unavailable');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('classifies a failed synchronization as a permanent task error', async () => {
    const runId = parseId('018f0000-0000-7000-8000-000000000003', 'SyncRun');
    const handler = createSourceSyncTaskHandler({
      run: () =>
        Promise.resolve(
          completedSyncResult({
            runId,
            status: 'failed',
            coverage: 'unknown',
          }) as never,
        ),
    });

    await expect(
      handler.execute(
        {
          signal: new AbortController().signal,
          clock: { now: () => utcInstant(1) },
          logger: silentLogger,
          services: {},
        },
        { sourceId: '018f0000-0000-7000-8000-000000000002', trigger: 'manual' },
      ),
    ).rejects.toMatchObject({ category: 'permanent' });
  });

  it('retries a partial synchronization when coverage diagnostics are temporary', async () => {
    const runId = parseId('018f0000-0000-7000-8000-000000000003', 'SyncRun');
    const handler = createSourceSyncTaskHandler({
      run: () =>
        Promise.resolve(
          completedSyncResult({
            runId,
            status: 'partial',
            coverage: 'partial',
            errorCategory: 'temporary',
            errorSummary: 'Pagination total changed.',
          }) as never,
        ),
    });

    await expect(
      handler.execute(
        {
          signal: new AbortController().signal,
          clock: { now: () => utcInstant(1) },
          logger: silentLogger,
          services: {},
        },
        { sourceId: '018f0000-0000-7000-8000-000000000002', trigger: 'manual' },
      ),
    ).rejects.toMatchObject({ category: 'network_temporary' });
  });

  it('首个来源中途限流后，恢复已入库的千条以上职位，只对并集评分一次', async () => {
    const sourceId = '018f0000-0000-7000-8000-000000000002';
    const jobIds = Array.from({ length: 1001 }, (_, i) => 'job-' + String(i));
    const failureCause = new SourceError('rate_limited', 'Please wait', { retryAfterAt: 12345 });
    const run = vi
      .fn()
      .mockResolvedValueOnce(
        completedSyncResult({
          runId: 'partial',
          status: 'partial',
          coverage: 'partial',
          errorCategory: 'rate_limited',
          failureCause,
          scorableJobIds: jobIds,
        }),
      )
      .mockResolvedValueOnce(
        completedSyncResult({
          runId: 'final',
          status: 'succeeded',
          coverage: 'complete',
          scorableJobIds: ['job-0', 'new'],
        }),
      );
    const expected = [...jobIds, 'new'];
    const scoringStage = {
      run: vi.fn(() =>
        Promise.resolve({
          kind: 'completed' as const,
          progress: {
            items: expected.map((jobId) => ({
              jobId,
              status: 'succeeded' as const,
              result: null,
              error: null,
            })),
            degraded: 0,
          },
        }),
      ),
    };
    const handler = createSourceSyncTaskHandler({ run }, { scoringStage });
    let saved: unknown;
    const context = {
      signal: new AbortController().signal,
      clock: { now: () => utcInstant(1) },
      logger: silentLogger,
      services: {},
      checkpoint: (value: unknown) => {
        saved = value;
      },
    };
    const payload = handler.payloadSchema.parse({ sourceId, trigger: 'manual' });
    await expect(handler.execute(context, payload)).rejects.toMatchObject({
      category: 'rate_limited',
      retryAfterAt: 12345,
    });
    expect(scoringStage.run).not.toHaveBeenCalled();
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
    const runId = parseId('018f0000-0000-7000-8000-000000000003', 'SyncRun');
    const run = vi.fn(() =>
      Promise.resolve(
        completedSyncResult({
          runId,
          status: 'succeeded',
          coverage: 'complete',
          scorableJobIds: ['job-a', 'job-b'],
        }) as never,
      ),
    );
    const checkpoint = vi.fn();
    const scoringStage = {
      run: vi.fn(() =>
        Promise.resolve({
          kind: 'completed' as const,
          progress: {
            items: [
              {
                jobId: 'job-a',
                status: 'succeeded' as const,
                result: { matchResultId: 'm-a', matchAdviceId: null, degraded: false },
                error: null,
              },
              {
                jobId: 'job-b',
                status: 'succeeded' as const,
                result: { matchResultId: 'm-b', matchAdviceId: null, degraded: true },
                error: null,
              },
            ],
            degraded: 1,
          },
        }),
      ),
    };
    const handler = createSourceSyncTaskHandler({ run }, { scoringStage });

    const output = await handler.execute(
      {
        signal: new AbortController().signal,
        clock: { now: () => utcInstant(1) },
        logger: silentLogger,
        services: {},
        checkpoint,
      },
      { sourceId: '018f0000-0000-7000-8000-000000000002', trigger: 'manual' },
    );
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
      const runId = parseId('018f0000-0000-7000-8000-000000000003', 'SyncRun');
      const run = vi.fn(() =>
        Promise.resolve(
          completedSyncResult({
            runId,
            status: 'succeeded',
            coverage: 'complete',
            scorableJobIds: ['job-a', 'job-b'],
          }) as never,
        ),
      );
      const scoringStage = {
        run: () =>
          Promise.resolve({
            kind: 'completed' as const,
            progress: {
              items: [
                {
                  jobId: 'job-a',
                  status: 'succeeded' as const,
                  result: null,
                  error: null,
                },
                {
                  jobId: 'job-b',
                  status: 'failed' as const,
                  result: null,
                  error: '评分失败。',
                  ...(category ? { errorCategory: category } : {}),
                  ...(retryable === undefined ? {} : { retryable }),
                },
              ],
              degraded: 0,
            },
          }),
      };
      const handler = createSourceSyncTaskHandler({ run }, { scoringStage });

      await expect(
        handler.execute(
          {
            signal: new AbortController().signal,
            clock: { now: () => utcInstant(1) },
            logger: silentLogger,
            services: {},
          },
          { sourceId: '018f0000-0000-7000-8000-000000000002', trigger: 'manual' },
        ),
      ).rejects.toMatchObject({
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
      const runId = parseId('018f0000-0000-7000-8000-000000000003', 'SyncRun');
      const handler = createSourceSyncTaskHandler(
        {
          run: () =>
            Promise.resolve(
              completedSyncResult({
                runId,
                status: 'succeeded',
                coverage: 'complete',
                scorableJobIds: ['job-a', 'job-b'],
              }) as never,
            ),
        },
        {
          scoringStage: {
            run: () =>
              Promise.resolve({
                kind: 'completed',
                progress: {
                  degraded: 0,
                  items: [first, second].map((category, index) => ({
                    jobId: `job-${String(index)}`,
                    status: 'failed' as const,
                    result: null,
                    errorCategory: category,
                    error: category === 'invalid_config' ? '配置失败。' : '网络失败。',
                  })),
                },
              }),
          },
        },
      );
      await expect(
        handler.execute(
          {
            signal: new AbortController().signal,
            clock: { now: () => utcInstant(1) },
            logger: silentLogger,
            services: {},
          },
          { sourceId: '018f0000-0000-7000-8000-000000000002', trigger: 'manual' },
        ),
      ).rejects.toMatchObject({
        category: 'invalid_config',
        retryable: false,
        safeSummary: '评分 0/2 完成。配置失败。',
      });
    },
  );

  it('skips scoring stage entirely when the stage port is not injected', async () => {
    const runId = parseId('018f0000-0000-7000-8000-000000000003', 'SyncRun');
    const run = vi.fn(() =>
      Promise.resolve(
        completedSyncResult({
          runId,
          status: 'succeeded',
          coverage: 'complete',
          scorableJobIds: ['job-a'],
        }) as never,
      ),
    );
    const handler = createSourceSyncTaskHandler({ run });
    const output = await handler.execute(
      {
        signal: new AbortController().signal,
        clock: { now: () => utcInstant(1) },
        logger: silentLogger,
        services: {},
      },
      { sourceId: '018f0000-0000-7000-8000-000000000002', trigger: 'manual' },
    );
    expect(output).toMatchObject({ runId, status: 'succeeded' });
    expect('scoring' in output).toBe(false);
  });

  it('skips completed discovery runs and resumes from checkpoint', async () => {
    const sourceIds = [
      '018f0000-0000-7000-8000-000000000012',
      '018f0000-0000-7000-8000-000000000014',
    ];
    const runIds = [
      parseId('018f0000-0000-7000-8000-000000000015', 'SyncRun'),
      parseId('018f0000-0000-7000-8000-000000000016', 'SyncRun'),
    ];
    const fallbackRunId = parseId('018f0000-0000-7000-8000-000000000017', 'SyncRun');
    const run = vi.fn(({ sourceId }: { readonly sourceId: string }) => {
      const index = sourceIds.indexOf(sourceId);
      return Promise.resolve(
        completedSyncResult({
          runId: runIds[index] ?? fallbackRunId,
          status: 'succeeded',
          coverage: 'complete',
          scorableJobIds: [sourceId === sourceIds[0] ? 'job-x' : 'job-y'],
        }) as never,
      );
    });
    const scoringStage = {
      run: vi.fn(() =>
        Promise.resolve({
          kind: 'completed' as const,
          progress: { items: [], degraded: 0 },
        }),
      ),
    };
    const handler = createSourceSyncTaskHandler({ run }, { scoringStage });
    const resume = {
      runs: [
        {
          sourceId: sourceIds[0] ?? '',
          runId: runIds[0] ?? fallbackRunId,
          status: 'succeeded' as const,
          coverage: 'complete' as const,
        },
      ],
      accJobIds: ['job-x'],
    };
    const output = await handler.execute(
      {
        signal: new AbortController().signal,
        clock: { now: () => utcInstant(1) },
        logger: silentLogger,
        services: {},
      },
      { sourceIds, trigger: 'manual', resume },
    );
    // 1、恢复时跳过已完成来源，只补跑剩余来源；评分阶段收到累计职位并集。
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]?.[0]).toMatchObject({ sourceId: sourceIds[1] });
    expect(scoringStage.run).toHaveBeenCalledOnce();
    expect(output).toMatchObject({
      runs: [
        { sourceId: sourceIds[0], status: 'succeeded' },
        { sourceId: sourceIds[1], status: 'succeeded' },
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
    await expect(
      registry.execute(
        'fixture.task',
        {
          signal: new AbortController().signal,
          clock: { now: () => utcInstant(1) },
          logger: {
            info(event, fields): void {
              void event;
              void fields;
            },
            warn(event, fields): void {
              void event;
              void fields;
            },
            error(event, fields): void {
              void event;
              void fields;
            },
          },
          services: {},
        },
        'payload',
      ),
    ).rejects.toMatchObject({ category: 'validation_failed' });
  });

  it('provides a strict void output schema', () => {
    voidTaskOutputSchema.parse(undefined);
    expect(() => {
      voidTaskOutputSchema.parse('unexpected');
    }).toThrow();
  });
});

describe('RetryPolicy', () => {
  it('applies exponential backoff, deterministic jitter and the delay cap', () => {
    const policy = new RetryPolicy(
      { next: () => 1 },
      { baseDelayMs: 100, maximumDelayMs: 450, jitterRatio: 0.2 },
    );
    expect(
      policy.decide({
        category: 'network_temporary',
        attemptCount: 3,
        maxAttempts: 5,
        now: utcInstant(1_000),
      }).availableAt,
    ).toBe(1_480);
    expect(
      policy.decide({
        category: 'upstream_5xx',
        attemptCount: 20,
        maxAttempts: 30,
        now: utcInstant(1_000),
      }).availableAt,
    ).toBe(1_540);
    expect(
      policy.decide({
        category: 'io_temporary',
        attemptCount: 1,
        maxAttempts: 3,
        now: utcInstant(1_000),
      }).retry,
    ).toBe(true);
  });

  it('does not retry permanent categories or exhausted tasks', () => {
    const policy = new RetryPolicy({ next: () => 0.5 });
    expect(
      policy.decide({
        category: 'invalid_config',
        attemptCount: 1,
        maxAttempts: 5,
        now: utcInstant(1),
      }),
    ).toEqual({ retry: false, availableAt: null });
    expect(
      policy.decide({
        category: 'rate_limited',
        attemptCount: 5,
        maxAttempts: 5,
        now: utcInstant(1),
      }),
    ).toEqual({ retry: false, availableAt: null });
  });

  it('honors an explicit task-level retry override without changing category defaults', () => {
    const policy = new RetryPolicy({ next: () => 0.5 });
    expect(
      policy.decide({
        category: 'parse_changed',
        attemptCount: 1,
        maxAttempts: 3,
        now: utcInstant(1),
      }).retry,
    ).toBe(false);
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
  it('只继承已完成位置和跳过原因，恢复后不重抓跳过项', async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce('missing_official_body')
      .mockResolvedValueOnce('superseded')
      .mockResolvedValueOnce('closed')
      .mockRejectedValueOnce(new SourceError('access_blocked', '验证请求'))
      .mockResolvedValueOnce('enriched');
    const handler = createSourceJobDetailTaskHandler({ run });
    const payload = handler.payloadSchema.parse({
      sourceId: '018f0000-0000-7000-8000-000000000211',
      runId: '01a06074-96ee-7c4e-a89a-7027d4fc9c13',
      items: ['1', '2', '3', '4'].map((externalJobId) => ({
        listContentHash: 'a'.repeat(64),
        adapterVersion: 'fixture',
        discovered: { externalJobId, sourceUrl: 'https://example.com', raw: {} },
      })),
    });
    const context = {
      signal: new AbortController().signal,
      clock: { now: () => utcInstant(1) },
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      services: {},
      checkpoint: vi.fn(),
    };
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
    const payload = handler.payloadSchema.parse({
      sourceId: '018f0000-0000-7000-8000-000000000211',
      runId: '01a06074-96ee-7c4e-a89a-7027d4fc9c13',
      items: ['1', '2'].map((externalJobId) => ({
        listContentHash: 'a'.repeat(64),
        adapterVersion: 'fixture',
        discovered: { externalJobId, sourceUrl: 'https://example.com', raw: {} },
      })),
    });
    const context = {
      signal: controller.signal,
      clock: { now: () => utcInstant(1) },
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      services: {},
      checkpoint: vi.fn(),
    };
    await expect(handler.execute(context, payload)).rejects.toThrow('验证请求');
    expect(context.checkpoint).toHaveBeenCalledWith({
      completed: [],
      failures: [{ index: 0, message: '验证请求' }],
    });
    controller.abort();
    await expect(handler.execute(context, payload)).rejects.toThrow();
    expect(run).toHaveBeenCalledTimes(1);
  });
  it('leaves temporary network failures to the shared retry policy', async () => {
    const handler = createSourceJobDetailTaskHandler({
      run: () => Promise.reject(new SourceError('temporary', 'Tencent detail request timed out.')),
    });

    await expect(
      handler.execute(
        {
          signal: new AbortController().signal,
          clock: { now: () => utcInstant(1) },
          logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
          services: {},
        },
        {
          sourceId: '018f0000-0000-7000-8000-000000000211',
          runId: '01a06074-96ee-7c4e-a89a-7027d4fc9c13',
          items: [
            {
              listContentHash: 'a'.repeat(64),
              adapterVersion: '1.0.0',
              discovered: {
                externalJobId: '1231829074692139076',
                sourceUrl: 'https://join.qq.com/post_detail.html?postid=1231829074692139076',
                raw: {},
              },
            },
          ],
        },
      ),
    ).rejects.toMatchObject({
      category: 'network_temporary',
      retryable: null,
      safeSummary: 'Tencent detail request timed out.',
    });
  });

  it('keeps the parse category and diagnostic while marking it retryable', async () => {
    const handler = createSourceJobDetailTaskHandler({
      run: () =>
        Promise.reject(
          new SourceError(
            'parse_changed',
            'Tencent detail response changed: data.desc is missing.',
          ),
        ),
    });

    await expect(
      handler.execute(
        {
          signal: new AbortController().signal,
          clock: { now: () => utcInstant(1) },
          logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
          services: {},
        },
        {
          sourceId: '018f0000-0000-7000-8000-000000000211',
          runId: '01a06074-96ee-7c4e-a89a-7027d4fc9c13',
          items: [
            {
              listContentHash: 'a'.repeat(64),
              adapterVersion: '1.0.0',
              discovered: {
                externalJobId: '1231829074692139076',
                sourceUrl: 'https://join.qq.com/post_detail.html?postid=1231829074692139076',
                raw: {},
              },
            },
          ],
        },
      ),
    ).rejects.toMatchObject({
      category: 'parse_changed',
      retryable: true,
      safeSummary: 'Tencent detail response changed: data.desc is missing.',
    });
  });
});

describe('source.sync task errors', () => {
  it('preserves safe preflight diagnostics instead of replacing them with a generic failure', async () => {
    const { createSourceSyncTaskHandler } =
      await import('@jobhunter/recruitment/sync/job-sync-handler');
    const handler = createSourceSyncTaskHandler({
      run: () =>
        Promise.reject(
          new SourceError('invalid_config', '请先在个人资料中确认目标岗位，再同步职位。'),
        ),
    });

    await expect(
      handler.execute(
        {
          signal: new AbortController().signal,
          clock: { now: () => utcInstant(1) },
          logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
          services: {},
        },
        { sourceId: '018f0000-0000-7000-8000-000000000211', trigger: 'manual' },
      ),
    ).rejects.toMatchObject({
      category: 'invalid_config',
      safeSummary: '请先在个人资料中确认目标岗位，再同步职位。',
    });
  });
});
