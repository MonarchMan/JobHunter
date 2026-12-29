import type { WebSourceSyncTaskDetail, WebTask } from '@jobhunter/recruitment/contracts/web';
import { labelStatus, taskStatusLabels } from '../components/status-labels.js';
import { taskErrorCopy } from './task-error-copy.js';

const timeFormatter = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'short',
  timeZone: 'Asia/Shanghai',
  timeStyle: 'medium',
});

/** 列表和弹窗沿用任务筛选的时区，避免同一时间在不同设备显示不一致。 */
export function diagnosticTime(value: string | null): string {
  return value ? timeFormatter.format(new Date(value)) : '—';
}

/** 任务详情和来源卡片只需同步结果与诊断字段即可判定异常。 */
type SyncRun = Pick<
  NonNullable<WebSourceSyncTaskDetail['run']>,
  'status' | 'coverage' | 'errorCategory' | 'errorSummary'
>;

/** 只有已结束的扫描才能判定覆盖不完整，运行中的 unknown 是正常初始值。 */
function incomplete(run: SyncRun): boolean {
  return (
    run.status !== 'running' &&
    (run.status === 'partial' || run.status === 'failed' || run.coverage !== 'complete')
  );
}

/** 完整覆盖也可能有单条职位诊断，成功的父任务仍需展示该警告。 */
export function hasSyncRunIssue(run: SyncRun): boolean {
  return (
    incomplete(run) ||
    (run.status !== 'running' && (Boolean(run.errorCategory) || Boolean(run.errorSummary)))
  );
}

/** 保留调度中的状态；完成后结合所有来源结果显示警告，并汇总可展示的错误。 */
export function taskPresentation(
  task: Pick<WebTask, 'status' | 'sourceSync' | 'errorSummary'> &
    Partial<Pick<WebTask, 'errorCategory' | 'diagnostic'>>,
): {
  label: string;
  status: string;
  error: string;
  warning: boolean;
  errorCategory: string | null;
  errorTitle: string;
} {
  if (task.status === 'pending') {
    return {
      label: labelStatus(taskStatusLabels, task.status),
      status: task.status,
      error: '',
      warning: false,
      errorCategory: null,
      errorTitle: '',
    };
  }
  const sources = task.sourceSync?.sources?.length
    ? task.sourceSync.sources
    : task.sourceSync
      ? [task.sourceSync]
      : [];
  const runs = sources.flatMap((source) => (source.run ? [source.run] : []));
  // 1、任务成功结束后才汇总本次任务与各来源已记录的诊断。
  const warning =
    task.status === 'succeeded' &&
    (Boolean(task.errorCategory) || Boolean(task.errorSummary) || runs.some(hasSyncRunIssue));
  // 2、保留真实摘要；仅已结束且不完整的来源生成兜底提示。
  const primarySummary = task.errorSummary
    ?.replace(/^同步已提交；(?=评分 \d+\/\d+ 完成。)/u, '')
    .replace(
      /^(评分 \d+\/\d+ 完成。)职位分析 is temporarily unavailable\.$/u,
      '$1职位分析暂时无法完成。',
    )
    .replace(/职位分析 output was rejected\.$/u, '职位分析未生成符合要求的结果。');
  const primary = taskErrorCopy(primarySummary, task.errorCategory, warning);
  const errors = [
    task.diagnostic?.message ?? primary.message,
    ...sources.map((source) => {
      if (!source.run) return null;
      const message = taskErrorCopy(source.run.errorSummary, source.run.errorCategory).message;
      const reason =
        message.length > 0
          ? message
          : incomplete(source.run)
            ? '同步未完整完成，系统未记录具体错误原因。'
            : null;
      return reason && sources.length > 1 ? `${source.sourceSlug}：${reason}` : reason;
    }),
  ].filter((value): value is string => Boolean(value));
  const issue = runs.find(hasSyncRunIssue);
  return {
    label: warning
      ? '警告'
      : task.status === 'succeeded'
        ? '完成'
        : labelStatus(taskStatusLabels, task.status),
    status: warning ? 'warning' : task.status,
    error: [...new Set(errors)].join('；'),
    warning,
    errorTitle:
      task.diagnostic?.title ??
      (primarySummary || task.errorCategory
        ? primary.title
        : taskErrorCopy(issue?.errorSummary, issue?.errorCategory, task.status === 'succeeded')
            .title),
    errorCategory:
      task.errorCategory ??
      ([
        ...new Set(
          runs.map((run) => run.errorCategory).filter((value): value is string => Boolean(value)),
        ),
      ].join('；') ||
        null),
  };
}
