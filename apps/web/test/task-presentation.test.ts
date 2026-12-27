import { expect, it, describe } from 'vitest';
import type { WebSourceSyncTaskDetail } from '@jobhunter/recruitment/contracts/web';
import { taskPresentation } from '../app/tasks/task-presentation.js';
import { taskNetworkAdvice } from '../app/tasks/task-error-copy.js';
import { assertExamples } from '../../../scripts/test/examples.js';
import { taskTimeRange } from '../src/server/task-time-range.js';
import { scheduleLabel } from '../app/sources/schedule-label.js';
import { parseSchedule, scheduleExpression } from '../app/sources/schedule-model.js';

it('识别历史连接错误码，配置失败不显示检查网络的建议', () => {
  const advice = '请检查网络连接或代理设置，然后重试。';
  expect(taskNetworkAdvice(null, 'ECONNRESET')).toBe(advice);
  expect(taskNetworkAdvice(null, 'UND_ERR_CONNECT_TIMEOUT')).toBe(advice);
  expect(taskNetworkAdvice('invalid_config', '模型配置无效。')).toBeNull();
});

it('优先展示平台的具体诊断，并为历史任务提供可读标题', () => {
  const task = {
    status: 'failed' as const,
    sourceSync: null,
    errorCategory: 'permanent',
    errorSummary: 'Platform request failed: session_unavailable',
  };
  expect(taskPresentation(task).errorTitle).toBe('浏览器连接或平台会话不可用');
  expect(
    taskPresentation({
      ...task,
      diagnostic: {
        title: '浏览器调试端口文件读取受限',
        message: '请检查启动 JobHunter 的应用是否有读取权限。',
      },
    }),
  ).toMatchObject({
    errorTitle: '浏览器调试端口文件读取受限',
    error: '请检查启动 JobHunter 的应用是否有读取权限。',
  });
});

it('presents a historical sync scoring failure without the old prefix or mixed wording', () => {
  expect(
    taskPresentation({
      status: 'failed',
      sourceSync: null,
      errorSummary: '同步已提交；评分 0/1 完成。职位分析 is temporarily unavailable.',
    }).error,
  ).toBe('评分 0/1 完成。职位分析暂时无法完成。');
});

/** 构造部分同步结果，覆盖正常结束但业务部分完成的场景。 */
const source = {
  companyName: '测试公司',
  channel: 'intern',
  sourceSlug: 'test-source',
  adapterKey: 'test.source',
  trigger: 'manual',
  run: {
    id: 'run',
    status: 'partial',
    coverage: 'partial',
    errorCategory: null,
    errorSummary: '第二页获取失败',
    stats: {
      discovered: 10,
      created: 10,
      revised: 0,
      unchanged: 0,
      filtered: 0,
      skippedMissingOfficialBody: 0,
      isolated: 0,
      restored: 0,
      staled: 0,
      closed: 0,
    },
  },
} satisfies WebSourceSyncTaskDetail;

const partial = source.run;
const running = { ...partial, status: 'running', coverage: 'unknown', errorSummary: null } as const;
const complete = {
  ...partial,
  status: 'succeeded',
  coverage: 'complete',
  errorSummary: null,
} as const;
type Run = NonNullable<WebSourceSyncTaskDetail['run']>;

/** 统一构造来源任务，状态只根据已结束的扫描和真实错误决定。 */
function present(
  run: Run,
  status: Parameters<typeof taskPresentation>[0]['status'] = 'succeeded',
  errorSummary: string | null = null,
): ReturnType<typeof taskPresentation> {
  return taskPresentation({ status, errorSummary, sourceSync: { ...source, run } });
}

it('未完成的扫描和等待重试不产生伪错误，真实摘要仍可见', () => {
  for (const status of ['pending', 'running', 'succeeded'] as const) {
    expect(present(running, status)).toMatchObject({ error: '', warning: false });
  }
  expect(present(running, 'running', '真实错误').error).toBe('真实错误');
  expect(present({ ...running, errorSummary: '来源错误' }, 'running').error).toBe('来源错误');
  expect(present(partial, 'pending', '历史错误')).toMatchObject({
    error: '',
    errorCategory: null,
    warning: false,
  });
  for (const status of ['pending', 'running', 'failed', 'cancelled'] as const) {
    expect(present(partial, status)).toMatchObject({ status, warning: false });
  }
});

it('区分部分完成、正常过滤和隔离警告', () => {
  expect(present(partial)).toMatchObject({ status: 'warning', error: '第二页获取失败' });
  expect(present({ ...complete, stats: { ...complete.stats, filtered: 1 } }).warning).toBe(false);
  expect(
    present({
      ...complete,
      errorCategory: 'isolated_items',
      stats: { ...complete.stats, isolated: 1 },
    }),
  ).toMatchObject({ warning: true, errorTitle: '部分职位已跳过' });
  expect(present({ ...complete, coverage: 'unknown' }).warning).toBe(true);
  expect(present(complete, 'succeeded', '异常').warning).toBe(true);
});
it('任务没有错误类别时使用来源警告类别，并优先保留任务自身错误', () => {
  const task = {
    status: 'succeeded' as const,
    errorSummary: null,
    sourceSync: { ...source, run: { ...partial, errorCategory: 'partial_coverage' } },
  };
  expect(taskPresentation(task).errorCategory).toBe('partial_coverage');
  expect(taskPresentation({ ...task, errorCategory: 'network_temporary' }).errorCategory).toBe(
    'network_temporary',
  );
});

it('不将运行中或失败任务误标为完成或警告', () => {
  for (const status of ['pending', 'running', 'failed', 'cancelled'] as const) {
    expect(taskPresentation({ status, sourceSync: source, errorSummary: null })).toMatchObject({
      status,
      warning: false,
    });
  }
  expect(
    taskPresentation({ status: 'succeeded', sourceSync: null, errorSummary: null }).label,
  ).toBe('完成');
});

it('聚合任务检查每个来源，并为无摘要的部分结果提供提示', () => {
  const incomplete = {
    ...source,
    sourceSlug: 'other',
    run: { ...partial, errorSummary: null },
  };
  const result = taskPresentation({
    status: 'succeeded',
    sourceSync: { ...source, run: null, sources: [source, incomplete] },
    errorSummary: null,
  });
  expect(result.warning).toBe(true);
  expect(result.error).toContain('test-source：第二页获取失败');
  expect(result.error).toContain('other：同步未完整完成');
});

describe('任务诊断时间范围', () => {
  const now = Date.parse('2026-11-08T04:00:00Z');
  const midnight = Date.parse('2026-11-07T16:00:00Z');
  assertExamples([undefined, null, '', 'invalid'])('缺失或非法范围 %s 默认当天', (value) => {
    expect(taskTimeRange(value, now)).toEqual({
      range: 'today',
      since: midnight,
      before: midnight + 86_400_000,
    });
  });
  assertExamples([
    ['today', 1],
    ['7d', 7],
    ['30d', 30],
  ] as const)('%s 包含当天并按自然日回溯', (range, days) => {
    expect(taskTimeRange(range, now)).toEqual({
      range,
      since: midnight - (days - 1) * 86_400_000,
      before: midnight + 86_400_000,
    });
  });
  it('北京时间午夜切日，不能使用 UTC 午夜', () => {
    expect(taskTimeRange('today', midnight - 1).since).toBe(midnight - 86_400_000);
    expect(taskTimeRange('today', midnight).since).toBe(midnight);
    expect(taskTimeRange('all', now)).toEqual({ range: 'all' });
  });
});

it('无损往返常用计划并保留复杂 cron，不允许空星期或不均匀小时周期', () => {
  for (const expression of ['0 3 * * *', '30 9 * * 1,3,5', '15 */6 * * *', '0 9 1 * *']) {
    expect(scheduleExpression(parseSchedule(expression))).toBe(expression);
  }
  expect(scheduleExpression(parseSchedule('0 9 * * 1-5'))).toBe('0 9 * * 1-5');
  expect(() => scheduleExpression({ ...parseSchedule('0 9 * * 1'), weekdays: [] })).toThrow(
    '至少选择一天',
  );
  expect(() => scheduleExpression({ ...parseSchedule('0 * * * *'), hours: 5 })).toThrow();
  expect(scheduleLabel('15 */6 * * *')).toBe('每 6 小时（第 15 分钟）');
});
