import { assertExamples } from '../../../scripts/test/examples.js';
import { expect, it, vi, describe } from 'vitest';
import { SystemIdGenerator, parseId, utcInstant } from '@jobhunter/common/domain';
import { observePlatformRound } from '@jobhunter/recruitment/platform-application/platform-observation';
import { platformFailure } from '@jobhunter/recruitment/platform-application/platform-progress';
import { PlatformError } from '@jobhunter/recruitment/platform-contracts';
import type { TaskRecord } from '@jobhunter/common/tasks';
import { presentBatchProgress } from '../src/diagnostics/task-progress.js';

/** 合成任务记录只用于本地时钟和隔离测试，不访问浏览器。 */
function task(provider: string, status: TaskRecord['status'], round = 0): TaskRecord {
  return {
    id: parseId(new SystemIdGenerator().generate(), 'Task'),
    taskType: `platform.${provider}`,
    status,
    payload: { action: 'next', generation: 1 },
    idempotencyKey: `${provider}:stability:1:${String(round)}:next`,
    concurrencyKey: null,
    priority: 0,
    attemptCount: 1,
    availableAt: utcInstant(0),
    leaseOwner: null,
    leaseExpiresAt: null,
    lastHeartbeatAt: null,
    cancelRequestedAt: null,
    errorCategory: null,
    errorSummary: null,
    createdAt: utcInstant(0),
    startedAt: null,
    finishedAt: null,
    result: { generation: 1, status: 'available', savedCount: 0, candidates: [], hasMore: false },
  };
}

assertExamples(['boss', 'zhilian', '51job', 'liepin'] as const)(
  '独立观察 %s 超过90秒仍可完成，不重复详情或末批',
  async (provider) => {
    const current = task(provider, 'pending');
    const rows = [task(provider === 'boss' ? 'zhilian' : 'boss', 'failed')];
    let now = 0;
    const enqueue = vi.fn(() => {
      rows.push(current);
      return { kind: 'enqueued' as const, task: current };
    });
    const cancel = vi.fn();
    const input = {
      provider,
      generation: 1,
      round: 0,
      deadline: 180000,
      tasks: {
        enqueue,
        cancel,
        get: () => (now > 90000 ? { ...current, status: 'succeeded' as const } : current),
        list: ({ taskType }: { taskType?: string }) =>
          rows.filter((row) => row.taskType === taskType),
      },
      connection: () => ({ generation: 1, status: 'available' }),
      verifySaved: vi.fn(),
      now: () => now,
      wait: () => {
        now += 60000;
        return Promise.resolve();
      },
    };
    expect(await observePlatformRound(input)).toMatchObject({
      provider,
      status: 'exhausted',
      saved: 0,
      detailVerified: false,
    });
    expect(now).toBe(120000);
    expect(cancel).not.toHaveBeenCalled();
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: `platform.${provider}`,
        payload: { action: 'next', generation: 1 },
      }),
    );
    rows[1] = { ...current, status: 'succeeded' };
    await expect(observePlatformRound({ ...input, round: 1 })).resolves.toMatchObject({
      status: 'exhausted',
    });
    await expect(observePlatformRound(input)).resolves.toMatchObject({ status: 'exhausted' });
    rows[1] = {
      ...current,
      status: 'succeeded',
      result: {
        generation: 1,
        status: 'available',
        savedCount: 0,
        candidates: [],
        hasMore: true,
        capacityReached: true,
      },
    };
    await expect(observePlatformRound({ ...input, round: 1 })).resolves.toMatchObject({
      status: 'exhausted',
      capacityReached: true,
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
  },
);

it('单条正文解析异常可计入已处理候选，未说明的缺失仍判定为未完成', async () => {
  const current = task('zhilian', 'succeeded');
  const result = {
    generation: 1,
    status: 'available',
    savedCount: 0,
    hasMore: true,
    candidates: [
      {
        externalJobId: 'a',
        externalCompanyId: 'c',
        title: '研发',
        company: '测试公司',
        city: '深圳',
        salary: '面议',
        experience: '不限',
        education: '本科',
        sourceUrl: 'https://example.org/job/a',
      },
    ],
  };
  const progress = {
    stage: 'complete',
    total: 1,
    processed: 1,
    saved: 0,
    skipped: 0,
    failure: null,
    skippedParse: { count: 1, externalJobId: 'a', reason: 'detail_description_format' },
  };
  const input = {
    provider: 'zhilian' as const,
    generation: 1,
    round: 0,
    deadline: 10,
    tasks: {
      enqueue: vi.fn(),
      cancel: vi.fn(),
      list: () => [current],
      get: () => ({ ...current, result: { ...result, progress } }),
    },
    connection: () => ({ generation: 1, status: 'available' }),
    verifySaved: vi.fn(),
  };
  await expect(observePlatformRound(input)).resolves.toMatchObject({
    status: 'passed',
    saved: 0,
    skipped: 1,
    detailVerified: false,
  });
  await expect(
    observePlatformRound({
      ...input,
      tasks: { ...input.tasks, get: () => ({ ...current, result }) },
    }),
  ).rejects.toThrow('Observation batch did not complete');
});

it('截止只取消本平台任务，失败前轮只阻止本平台', async () => {
  const current = task('boss', 'running');
  const cancel = vi.fn();
  const enqueue = vi.fn();
  const input = {
    provider: 'boss' as const,
    generation: 1,
    round: 0,
    deadline: 10,
    tasks: { enqueue, cancel, get: () => current, list: () => [current] },
    connection: () => ({ generation: 1, status: 'available' }),
    verifySaved: vi.fn(),
    now: () => 11,
  };
  await expect(observePlatformRound(input)).rejects.toThrow('deadline');
  expect(cancel).toHaveBeenCalledExactlyOnceWith(current.id);
  await expect(observePlatformRound({ ...input, round: 1 })).rejects.toThrow(
    'Previous observation',
  );
  expect(enqueue).not.toHaveBeenCalled();
});

it('错误投影不输出动态文本、未知原因和非整数业务码', () => {
  const error = new PlatformError('network_error', Number.NaN, 'cookie=secret');
  error.message = 'https://private/?token=secret';
  expect(platformFailure(error, false)).toEqual({
    category: 'network_error',
    businessCode: null,
    reason: null,
  });
  expect(
    platformFailure(new PlatformError('parse_changed', null, 'detail_identity'), false),
  ).toMatchObject({ reason: 'detail_identity' });
  expect(platformFailure(error, true)).toMatchObject({ category: 'cancelled', reason: null });
});

describe('批量任务进度投影', () => {
  it('总数来自冻结输入，成功和失败均计入已处理，重复及批次外项目不计入', () => {
    expect(
      presentBatchProgress(
        'match.score-batch',
        { jobRevisionIds: ['a', 'b', 'c'] },
        {
          items: [
            { jobRevisionId: 'a', status: 'succeeded', result: { private: 'secret' } },
            { jobRevisionId: 'b', status: 'failed' },
            { jobRevisionId: 'a', status: 'succeeded' },
            { jobRevisionId: 'outside', status: 'succeeded' },
          ],
        },
      ),
    ).toEqual({ total: 3, processed: 2 });
  });

  it('新批次和重试未发布本次检查点时均显示零进度', () => {
    expect(presentBatchProgress('match.score-batch', { jobRevisionIds: ['a'] }, null)).toEqual({
      total: 1,
      processed: 0,
    });
    expect(
      presentBatchProgress(
        'match.score-batch',
        {
          jobRevisionIds: ['a', 'b'],
          progress: { items: [{ jobRevisionId: 'a', status: 'succeeded' }] },
        },
        null,
      ),
    ).toEqual({ total: 2, processed: 0 });
  });

  it('普通任务和无效批次不伪造进度', () => {
    expect(presentBatchProgress('source.sync', {}, null)).toBeNull();
    expect(presentBatchProgress('match.score-batch', { jobRevisionIds: [] }, null)).toBeNull();
    expect(
      presentBatchProgress('match.score-batch', { jobRevisionIds: ['a', 'a'] }, null),
    ).toBeNull();
  });
});
