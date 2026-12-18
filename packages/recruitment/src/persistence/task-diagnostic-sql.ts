import { scanTaskProjection } from './scan-task-sql.js';
import type { WebTaskFilterStatus } from '../contracts/web.js';

/** 任务查询统一使用 task_entries 别名，按本次任务及扫描诊断判断警告。 */
const taskWarningDiagnostic = `(COALESCE(task_entries.error_category,'')<>''
  OR COALESCE(task_entries.error_summary,'')<>'' OR EXISTS (
    SELECT 1 FROM tasks task
    JOIN ${scanTaskProjection} run ON run.id=task.id
    WHERE task.id = task_entries.id
      AND task.task_type = 'source.sync'
      AND json_extract(task.private_state, '$.trigger') IN ('manual', 'schedule', 'retry')
      AND run.status <> 'running'
      AND (run.status IN ('partial','failed') OR run.coverage<>'complete'
        OR COALESCE(run.error_category,'')<>'' OR COALESCE(run.error_summary,'')<>'')
  ))`;

const taskStatusPredicates: Readonly<Record<WebTaskFilterStatus, string>> = {
  pending: "task_entries.status='pending'",
  running: "task_entries.status='running'",
  failed: "task_entries.status='failed'",
  cancelled: "task_entries.status='cancelled'",
  warning: `(task_entries.status='succeeded' AND ${taskWarningDiagnostic})`,
  succeeded: `(task_entries.status='succeeded' AND NOT ${taskWarningDiagnostic})`,
};

/** 只组合已登记的固定谓词；状态并集不会重复计算同一任务。 */
export function taskStatusPredicate(statuses: readonly WebTaskFilterStatus[]): string {
  return `(${statuses.map((status) => taskStatusPredicates[status]).join(' OR ')})`;
}

/** 工作台行动提示共用列表的状态并集。 */
export const taskNeedsAttention = taskStatusPredicate(['failed', 'warning']);
