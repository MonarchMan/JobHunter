'use client';
import type { WebTask, WebTaskOrder } from '@jobhunter/recruitment/contracts/web';
import type { ReactElement, ReactNode } from 'react';
import { useSearchParams } from 'next/navigation.js';
import { useTaskPause } from './task-auto-refresh.js';
import type { readDiagnostics } from '../../src/server/task-list-page.js';
import { usePageSnapshot } from '../../src/client/use-page-snapshot.js';
import { pageHref } from '../../src/shared/page-href.js';
import type { SearchParameterSource } from '../../src/server/job-query.js';
import { agentRunStatusLabels, labelStatus } from '../components/status-labels.js';
import { TableRequestScope } from '../components/lists/table-request.js';
import { TruncatedText } from '../components/lists/truncated-text.js';
import { DataTable, type TableColumn } from '../components/lists/data-table.js';
import { TaskActions } from './task-actions.js';
import { taskPresentation } from './task-presentation.js';
import { TaskFilterForm } from './task-filter-form.js';
import {
  AgentRunDetailsDialog,
  DiagnosticRecord,
  TaskDetailsDialog,
} from './diagnostic-details.js';
import { CurrencySelect } from './currency-select.js';
import dataTableStyles from '../components/lists/data-table.module.css';
import styles from './page.module.css';

const timeFormatter = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'short',
  timeZone: 'Asia/Shanghai',
  timeStyle: 'medium',
});

/** 列表共享格式化器，避免为每个时间单元格重复创建实例。 */
function time(value: string | null): string {
  return value ? timeFormatter.format(new Date(value)) : '—';
}

/** 根据开始和完成时间显示执行耗时；时间缺失时不推算未完成任务的最终耗时。 */
function taskDuration({
  status,
  startedAt,
  finishedAt,
}: Pick<WebTask, 'status' | 'startedAt' | 'finishedAt'>): string {
  if (status === 'pending' || status === 'running' || !startedAt || !finishedAt) return '—';
  const milliseconds = Date.parse(finishedAt) - Date.parse(startedAt);
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return '—';
  if (milliseconds < 1000) return `${String(milliseconds / 1000)} s`;
  const seconds = Math.floor(milliseconds / 1000);
  if (seconds < 60) return `${String(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${String(minutes)} min ${String(seconds % 60)} s`;
  return `${String(Math.floor(minutes / 60))} h ${String(minutes % 60)} min ${String(seconds % 60)} s`;
}

/** 将不同运行记录统一换算成当前页面选择的展示货币。汇率来自显式配置，避免页面隐式猜价。 */
function formatCost(
  rate: number,
  micros: number | null,
  sourceCurrency: string | null,
  displayCurrency: 'USD' | 'CNY',
): string {
  if (micros === null) return '—';

  const source = sourceCurrency === 'CNY' ? 'CNY' : 'USD';
  const amount = micros / 1_000_000;
  const converted =
    source === displayCurrency ? amount : displayCurrency === 'CNY' ? amount * rate : amount / rate;
  return `${displayCurrency === 'CNY' ? '¥' : '$'}${converted.toFixed(4)}`;
}

/** 两张表使用同一份分页诊断。暂停只阻止后台重读，显式筛选或刷新仍可替换快照。 */
export function DiagnosticTables({
  initial,
  at,
  search,
  parameters,
  taskOrder,
  fieldsKey,
  fields,
  revision,
  displayCurrency,
  currencyHrefs,
  rate,
}: {
  initial: ReturnType<typeof readDiagnostics>['diagnostics'];
  at: number;
  search: string;
  parameters: SearchParameterSource;
  taskOrder: WebTaskOrder | undefined;
  fieldsKey: string;
  fields: ReactNode;
  revision: string;
  displayCurrency: 'USD' | 'CNY';
  currencyHrefs: Record<'USD' | 'CNY', string>;
  rate: number;
}): ReactElement {
  const [paused] = useTaskPause();
  const location = useSearchParams();
  const selectedTask = location.get('task');
  const selectedAgent = location.get('agent');
  const snapshot = usePageSnapshot('tasks', search, '/api/tasks?' + search, initial, at, !paused);
  const diagnostics = snapshot.data ?? initial;
  const diagnosticsRevision = snapshot.dataUpdatedAt;

  /** 切换后台任务排序只重置任务页码，保留筛选和 Agent 的独立页码。 */
  function sortHeading(field: WebTaskOrder['field'], label: string): TableColumn {
    const direction = taskOrder?.field === field ? taskOrder.direction : undefined;
    const nextDirection = direction === 'desc' ? 'asc' : 'desc';
    const query = new URLSearchParams(pageHref(parameters, 'taskPage', 1));
    query.set('taskSort', field);
    query.set('taskDirection', nextDirection);
    return { label, sort: { href: `/tasks?${query.toString()}`, direction, nextDirection } };
  }

  return (
    <>
      <TaskFilterForm revision={revision} fieldsKey={fieldsKey} fields={fields}>
        <DataTable
          data-task-table
          label="后台任务列表"
          columns={[
            '任务',
            '状态',
            sortHeading('attempts', '尝试次数'),
            '错误',
            sortHeading('duration', '耗时'),
            '操作',
          ]}
          scrollClassName={styles.desktopTable}
          tableClassName={styles.taskTable}
          empty={
            diagnostics.tasks.length === 0 && (
              <>
                <strong>暂无后台任务</strong>
                <span>来源同步、健康检查或其他操作开始后，任务会显示在这里。</span>
              </>
            )
          }
          pagination={{
            total: diagnostics.taskPagination.total,
            pageSize: diagnostics.taskPagination.pageSize,
            pageParameter: 'taskPage',
            sizeParameter: 'taskPageSize',
            currentPage: diagnostics.taskPagination.current,
            totalPages: diagnostics.taskPagination.totalPages,
            label: '后台任务分页',
            scrollTargetId: 'task-heading',
            createHref: (page) => `/tasks${pageHref(parameters, 'taskPage', page)}`,
          }}
        >
          {diagnostics.tasks.map((task) => {
            const presentation = taskPresentation(task);
            const duration = taskDuration(task);
            const counts = task.jobDetailBatch?.counts;
            return (
              <DiagnosticRecord key={task.id}>
                <td role="cell" className={styles.cardTitle}>
                  <strong>
                    <TaskDetailsDialog
                      id={task.id}
                      kind={task.kind}
                      taskType={task.taskType}
                      revision={diagnosticsRevision}
                      openFromUrl={selectedTask === task.id}
                    />
                  </strong>
                  {counts ? (
                    <p className={styles.mobileOnly}>
                      总数 {counts.total}，成功 {counts.succeeded}，失败 {counts.failed}
                    </p>
                  ) : null}
                </td>
                <td role="cell">
                  <span className={`status status-${presentation.status}`}>
                    {presentation.label}
                  </span>
                </td>
                <td role="cell" className={styles.desktopOnly}>
                  {String(task.attemptCount)}
                </td>
                <td
                  role="cell"
                  className={presentation.error ? styles.cardError : styles.desktopOnly}
                >
                  {presentation.error ? <TruncatedText value={presentation.error} /> : '—'}
                </td>
                <td role="cell" className={duration === '—' ? styles.desktopOnly : styles.cardTime}>
                  <span className={styles.mobileOnly}>耗时 </span>
                  <TruncatedText
                    value={duration}
                    tooltip={`${time(task.startedAt)} - ${time(task.finishedAt)}`}
                  />
                </td>
                <td role="cell" className={styles.cardActions}>
                  <TaskActions task={task} />
                </td>
              </DiagnosticRecord>
            );
          })}
        </DataTable>
      </TaskFilterForm>

      <TableRequestScope>
        <section
          className={['panel', dataTableStyles.panel].filter(Boolean).join(' ')}
          aria-labelledby="agent-heading"
          data-agent-section
        >
          <div className={styles.sectionHeading}>
            <h2 id="agent-heading">Agent 运行</h2>
            <CurrencySelect value={displayCurrency} hrefs={currencyHrefs} />
          </div>
          <DataTable
            data-agent-table
            loading={false}
            label="Agent 运行列表"
            columns={['Agent', '状态', 'Token', '估算成本', '时间']}
            scrollClassName={styles.desktopTable}
            tableClassName={styles.agentTable}
            empty={
              diagnostics.agentRuns.length === 0 && (
                <>
                  <strong>暂无 Agent 运行记录</strong>
                  <span>简历提取、匹配或建议生成后，运行记录会显示在这里。</span>
                </>
              )
            }
            pagination={{
              total: diagnostics.agentPagination.total,
              pageSize: diagnostics.agentPagination.pageSize,
              pageParameter: 'agentPage',
              sizeParameter: 'agentPageSize',
              currentPage: diagnostics.agentPagination.current,
              totalPages: diagnostics.agentPagination.totalPages,
              label: 'Agent 运行分页',
              createHref: (page) => `/tasks${pageHref(parameters, 'agentPage', page)}`,
            }}
          >
            {diagnostics.agentRuns.map((run) => (
              <DiagnosticRecord key={run.id}>
                <td role="cell" className={styles.cardTitle}>
                  <AgentRunDetailsDialog run={run} openFromUrl={selectedAgent === run.id} />
                </td>
                <td role="cell">
                  <span className={`status status-${run.status}`}>
                    {labelStatus(agentRunStatusLabels, run.status)}
                  </span>
                </td>
                <td role="cell" className={styles.desktopOnly}>
                  {run.inputTokens ?? '—'} / {run.outputTokens ?? '—'}
                </td>
                <td role="cell" className={styles.desktopOnly}>
                  {/* 未报告用量的请求不抹去已知费用，实际缺价继续明示。 */}
                  {run.estimatedCostMicros !== null
                    ? formatCost(rate, run.estimatedCostMicros, run.costCurrency, displayCurrency)
                    : (run.hasUnpricedRequests ??
                        run.pricingVersion?.split(',').includes('unpriced'))
                      ? '未定价'
                      : formatCost(
                          rate,
                          run.knownCostMicros ?? null,
                          run.costCurrency,
                          displayCurrency,
                        )}
                </td>
                <td role="cell" className={styles.cardTime}>
                  {time(run.startedAt)}
                </td>
              </DiagnosticRecord>
            ))}
          </DataTable>
        </section>
      </TableRequestScope>
    </>
  );
}
