'use client';

import type {
  WebAgentRunDetail,
  WebAgentRunSummary,
  WebTask,
} from '@jobhunter/recruitment/contracts/web';
import type { ReactElement, ReactNode } from 'react';
import { isOutputError } from '@jobhunter/common/agent/errors';
import { taskGroupLabels, taskIdentity } from '@jobhunter/recruitment/contracts/presentation';
import { useEffect, useRef, useState } from 'react';
import {
  labelStatus,
  labelAgentKey,
  agentNormallyUsesSingleRequest,
  agentRunStatusLabels,
  taskStatusLabels,
} from '../components/status-labels.js';
import { Icon } from '../components/ui-icon.js';
import { ContextLink } from '../components/layout/context-navigation.js';
import { officialJobsHref } from '../../src/shared/context-navigation.js';
import { isPlatformProviderKey } from '@jobhunter/recruitment/contracts/platform';
import { TaskActions } from './task-actions.js';
import { TruncatedText } from '../components/lists/truncated-text.js';
import { selectionClick, tableRowClick } from '../components/lists/table-row-activation.js';
import dataTableStyles from '../components/lists/data-table.module.css';
import styles from './diagnostic-details.module.css';
import { AgentBillingDetails } from './agent-billing-details.js';
import { hasSyncRunIssue, taskPresentation } from './task-presentation.js';
import { taskNetworkAdvice } from './task-error-copy.js';

/** 桌面表格与窄屏卡片共用同一行；名称按钮提供键盘入口和焦点恢复。 */
export function DiagnosticRecord({ children }: Readonly<{ children: ReactNode }>): ReactElement {
  return (
    <tr
      role="row"
      className={styles.record}
      onClick={(event) => {
        if (!tableRowClick(event)) return;
        event.currentTarget.querySelector<HTMLButtonElement>('[data-record-details]')?.click();
      }}
    >
      {children}
    </tr>
  );
}

function time(value: string | null): string {
  return value
    ? new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'medium' }).format(
        new Date(value),
      )
    : '—';
}

const sourceChannelLabels = { intern: '实习', campus: '校招', social: '社招' } as const;
const sourceTriggerLabels = { manual: '手动', schedule: '定时', retry: '重试' } as const;
const syncRunStatusLabels = {
  running: '运行中',
  succeeded: '完成',
  partial: '警告',
  failed: '失败',
  cancelled: '已取消',
} as const;

function DialogShell({
  title,
  children,
  onClose,
  returnFocusTo,
  wide = false,
}: Readonly<{
  title: string;
  children: ReactElement;
  onClose: () => void;
  returnFocusTo: HTMLButtonElement | null;
  wide?: boolean;
}>): ReactElement {
  const dialogReference = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogReference.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      returnFocusTo?.focus({ preventScroll: true });
    };
  }, [returnFocusTo]);

  return (
    <dialog
      ref={dialogReference}
      className={[styles.dialog, wide && styles.wideDialog].filter(Boolean).join(' ')}
      aria-labelledby="diagnostic-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <header className={styles.header}>
        <h2 id="diagnostic-dialog-title">{title}</h2>
        <button
          type="button"
          className="button-close"
          onClick={onClose}
          autoFocus
          aria-label="关闭"
          title="关闭"
        >
          <Icon name="close" />
        </button>
      </header>
      {children}
    </dialog>
  );
}

/** 列表仅传入记录标识；只在弹窗打开期间读取完整详情。 */
export function TaskDetailsDialog({
  id,
  kind,
  taskType,
  revision,
  openFromUrl = false,
}: Readonly<
  Pick<WebTask, 'id' | 'kind' | 'taskType'> & { revision: number; openFromUrl?: boolean }
>): ReactElement {
  const [manualOpen, setOpen] = useState(false);
  const open = manualOpen || openFromUrl;
  const [task, setTask] = useState<WebTask | null>(null);
  const [mutationRevision, setMutationRevision] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const triggerReference = useRef<HTMLButtonElement>(null);
  const { name: displayName, group } = taskIdentity(taskType);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch(`/api/tasks/${id}`, { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        const body = (await response.json()) as { data?: WebTask; error?: { message?: string } };
        if (!response.ok || !body.data)
          throw new Error(body.error?.message ?? '任务详情加载失败。');
        if (controller.signal.aborted) return;
        setTask(body.data);
        setError(null);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : '任务详情加载失败。');
      });
    return () => {
      controller.abort();
    };
  }, [id, kind, open, revision, mutationRevision]);

  const presentation = task ? taskPresentation(task) : null;
  const networkAdvice = presentation
    ? taskNetworkAdvice(presentation.errorCategory, presentation.error)
    : null;
  const counts = task?.jobDetailBatch?.counts;
  const sourceSync = task?.sourceSync;
  const syncSources = sourceSync
    ? sourceSync.sources?.length
      ? sourceSync.sources
      : [sourceSync]
    : [];
  const progress = counts
    ? { total: counts.total, processed: counts.succeeded + counts.failed + counts.cancelled }
    : task?.batchProgress;
  return (
    <>
      <button
        ref={triggerReference}
        type="button"
        className={styles.trigger}
        data-record-details
        aria-haspopup="dialog"
        onClick={(event) => {
          if (!selectionClick(event)) setOpen(true);
        }}
      >
        {displayName}
      </button>
      {open ? (
        <DialogShell
          title="任务详情"
          returnFocusTo={triggerReference.current}
          onClose={() => {
            setOpen(false);
            setTask(null);
            setError(null);
            const url = new URL(window.location.href);
            if (url.searchParams.get('task') === id) {
              url.searchParams.delete('task');
              window.history.replaceState(null, '', url.pathname + url.search + url.hash);
            }
          }}
        >
          <div className={styles.body}>
            {!task && !error ? <p role="status">正在加载任务详情……</p> : null}
            {error ? <p role="alert">{error}</p> : null}
            {task && presentation ? (
              <>
                <dl className="facts">
                  <div>
                    <dt>ID</dt>
                    <dd>
                      <code>{task.id}</code>
                    </dd>
                  </div>
                  <div>
                    <dt>任务名称</dt>
                    <dd>{displayName}</dd>
                  </div>
                  {task.taskType === 'mailbox.sync@v1' && task.mailboxAddress ? (
                    <div className={styles.mailboxAddress}>
                      <dt>邮箱</dt>
                      <dd>{task.mailboxAddress}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>任务类型</dt>
                    <dd>{taskGroupLabels[group]}</dd>
                  </div>
                  <div>
                    <dt>状态</dt>
                    <dd>
                      {task.status === 'running' && progress ? (
                        <div className={styles.progress}>
                          <progress
                            aria-label="批量任务进度"
                            max={progress.total}
                            value={progress.processed}
                          />
                          <small>
                            已处理 {progress.processed} / {progress.total}
                          </small>
                        </div>
                      ) : (
                        <span className={`status status-${presentation.status}`}>
                          {presentation.label}
                        </span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>尝试次数</dt>
                    <dd>{String(task.attemptCount)}</dd>
                  </div>
                  <div>
                    <dt>创建时间</dt>
                    <dd>{time(task.createdAt)}</dd>
                  </div>
                  <div>
                    <dt>开始 - 完成</dt>
                    <dd>
                      {time(task.startedAt)} - {time(task.finishedAt)}
                    </dd>
                  </div>
                  {!task.queueManaged ? (
                    <div>
                      <dt>管理方式</dt>
                      <dd>
                        {task.managementHref ? (
                          <ContextLink href={task.managementHref} originParams={{ task: task.id }}>
                            查看流程
                          </ContextLink>
                        ) : task.taskType === 'maintenance.sqlite' ||
                          task.taskType === 'resume.export.cleanup@v1' ? (
                          '系统自动维护'
                        ) : (
                          '由外部流程管理'
                        )}
                      </dd>
                    </div>
                  ) : null}
                </dl>
                {task.jobDetailBatch ? (
                  <section className={styles.batchDetail} aria-label="职位详情同步统计">
                    <dl className="facts">
                      <div>
                        <dt>公司 / 招聘渠道</dt>
                        <dd>
                          {task.jobDetailBatch.companyName} /{' '}
                          {sourceChannelLabels[task.jobDetailBatch.channel]}
                        </dd>
                      </div>
                      <div>
                        <dt>物理来源</dt>
                        <dd>{task.jobDetailBatch.sourceSlug}</dd>
                      </div>
                      <div>
                        <dt>总数</dt>
                        <dd>{task.jobDetailBatch.counts.total}</dd>
                      </div>
                      <div>
                        <dt>等待 / 运行</dt>
                        <dd>
                          {String(task.jobDetailBatch.counts.pending)} /{' '}
                          {String(task.jobDetailBatch.counts.running)}
                        </dd>
                      </div>
                      <div>
                        <dt>成功 / 失败 / 取消</dt>
                        <dd>
                          {[
                            task.jobDetailBatch.counts.succeeded,
                            task.jobDetailBatch.counts.failed,
                            task.jobDetailBatch.counts.cancelled,
                          ]
                            .map(String)
                            .join(' / ')}
                        </dd>
                      </div>
                    </dl>
                  </section>
                ) : null}
                {sourceSync ? (
                  <section aria-labelledby={`source-sync-detail-${task.id}`}>
                    <h3 id={`source-sync-detail-${task.id}`}>
                      <ContextLink
                        href={officialJobsHref(
                          sourceSync.companyName,
                          sourceSync.channel,
                          sourceSync.sourceSlug,
                        )}
                        originParams={{ task: task.id }}
                        className="button-link"
                      >
                        官网同步信息
                      </ContextLink>
                    </h3>
                    {syncSources.map((source) => (
                      <section key={source.sourceSlug} aria-label={`${source.adapterKey} 同步结果`}>
                        <h4>
                          {/* 主来源由总标题链接，其余来源在各自的小标题保留精确定位。 */}
                          {source.sourceSlug === sourceSync.sourceSlug ? (
                            <>
                              {source.companyName} / {sourceChannelLabels[source.channel]} ·{' '}
                              {source.sourceSlug}
                            </>
                          ) : (
                            <ContextLink
                              href={officialJobsHref(
                                source.companyName,
                                source.channel,
                                source.sourceSlug,
                              )}
                              originParams={{ task: task.id }}
                              className="button-link"
                            >
                              {source.companyName} / {sourceChannelLabels[source.channel]} ·{' '}
                              {source.sourceSlug}
                            </ContextLink>
                          )}
                        </h4>
                        <dl className={['facts', styles.sourceFacts].filter(Boolean).join(' ')}>
                          <div>
                            <dt>同步状态</dt>
                            <dd>
                              {source.run
                                ? source.run.status === 'succeeded' && hasSyncRunIssue(source.run)
                                  ? '警告'
                                  : syncRunStatusLabels[source.run.status]
                                : '尚未开始'}
                            </dd>
                          </div>
                          <div>
                            <dt>触发方式</dt>
                            <dd>{sourceTriggerLabels[source.trigger]}</dd>
                          </div>
                          <div>
                            <dt>职位总数</dt>
                            <dd>{source.run?.stats.discovered ?? '—'}</dd>
                          </div>
                          <div>
                            <dt>新增 / 更新 / 未变化</dt>
                            <dd>
                              {source.run
                                ? [
                                    source.run.stats.created,
                                    source.run.stats.revised,
                                    source.run.stats.unchanged,
                                  ]
                                    .map(String)
                                    .join(' / ')
                                : '—'}
                            </dd>
                          </div>
                          <div>
                            <dt>已过滤</dt>
                            <dd>{source.run?.stats.filtered ?? '—'}</dd>
                          </div>
                          {source.run && source.run.stats.skippedMissingOfficialBody > 0 ? (
                            <div>
                              <dt>官网正文为空</dt>
                              <dd>{source.run.stats.skippedMissingOfficialBody}</dd>
                            </div>
                          ) : null}
                          <div>
                            <dt>恢复 / 过期 / 关闭</dt>
                            <dd>
                              {source.run
                                ? [
                                    source.run.stats.restored,
                                    source.run.stats.staled,
                                    source.run.stats.closed,
                                  ]
                                    .map(String)
                                    .join(' / ')
                                : '—'}
                            </dd>
                          </div>
                        </dl>
                      </section>
                    ))}
                  </section>
                ) : null}
                {task.syncScoring ? (
                  <section aria-label="评分阶段进度">
                    <h3>评分阶段进度</h3>
                    <dl className={['facts', styles.sourceFacts].filter(Boolean).join(' ')}>
                      <div>
                        <dt>已完成 / 总数</dt>
                        <dd>
                          {String(
                            task.syncScoring.items.filter((item) => item.status === 'succeeded')
                              .length,
                          )}{' '}
                          / {String(task.syncScoring.items.length)}
                        </dd>
                      </div>
                      <div>
                        <dt>失败</dt>
                        <dd>
                          {String(
                            task.syncScoring.items.filter((item) => item.status === 'failed')
                              .length,
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>降级（模型不可用）</dt>
                        <dd>{String(task.syncScoring.degraded)}</dd>
                      </div>
                    </dl>
                  </section>
                ) : null}
                {task.status === 'failed' || presentation.warning ? (
                  <section
                    className={presentation.warning ? styles.warningDetail : styles.failureDetail}
                    aria-labelledby="task-failure-heading"
                  >
                    <h3 id="task-failure-heading">
                      {presentation.warning ? '警告' : '失败'}：{presentation.errorTitle}
                    </h3>
                    <p>{presentation.error || '系统未记录具体原因。'}</p>
                    {networkAdvice ? <p>{networkAdvice}</p> : null}
                    {task.errorCategory === 'invalid_config' &&
                    task.taskType === 'mailbox.sync@v1' ? (
                      <ContextLink
                        href="/settings#settings-mailbox"
                        originParams={{ task: task.id }}
                      >
                        邮箱连接设置
                      </ContextLink>
                    ) : task.errorCategory === 'invalid_config' &&
                      (task.taskType.startsWith('match.') ||
                        task.taskType === 'resume.profile.extract' ||
                        task.taskType === 'ai.reply') ? (
                      <ContextLink href="/settings#settings-model" originParams={{ task: task.id }}>
                        AI 模型设置
                      </ContextLink>
                    ) : null}
                  </section>
                ) : null}
                {task.jobDetailBatch?.failures?.map((item) => (
                  <p key={item.index}>
                    第 {item.index + 1} 条 · {item.message}
                  </p>
                ))}
                <div className={['inline-actions', styles.detailActions].join(' ')}>
                  <TaskActions
                    task={task}
                    size="regular"
                    onComplete={() => {
                      setMutationRevision((value) => value + 1);
                    }}
                  />
                  <TaskRelatedLinks task={task} />
                </div>
              </>
            ) : null}
          </div>
        </DialogShell>
      ) : null}
    </>
  );
}

/** 只向用户呈现与当前任务有确切关系的业务结果。 */
function TaskRelatedLinks({ task }: { task: WebTask }): ReactElement | null {
  const related = task.navigation;
  if (!related && !task.jobDetailBatch) return null;
  const originParams = { task: task.id };
  const platform = task.taskType.startsWith('platform.')
    ? task.taskType.slice('platform.'.length)
    : '';
  const isScore = task.taskType.startsWith('match.');
  const isBatchScore = task.taskType === 'match.score-batch';
  const profile = related?.profileVersionId;
  const jobCount = related?.jobScopes.reduce((total, scope) => total + scope.count, 0) ?? 0;
  const single =
    related && isScore && task.taskType !== 'match.score-batch' && jobCount === 1
      ? related.jobScopes[0]
      : undefined;
  const links: { href: string; label: string }[] = [];
  if (task.jobDetailBatch) {
    links.push({
      href:
        officialJobsHref(
          task.jobDetailBatch.companyName,
          task.jobDetailBatch.channel,
          task.jobDetailBatch.sourceSlug,
        ) + (jobCount ? `&taskId=${encodeURIComponent(task.id)}` : ''),
      label: '职位',
    });
  }
  if (isPlatformProviderKey(platform) && jobCount > 0) {
    links.push({
      href: `/jobs?${new URLSearchParams({ source: 'platform', provider: platform, category: 'all', taskId: task.id, status: 'active,stale,closed' })}`,
      label: '查看本次采集职位',
    });
  } else if (single) {
    links.push({
      href: `/jobs/${single.jobId}${profile ? `?profile=${encodeURIComponent(profile)}` : ''}`,
      label: '查看职位详情',
    });
  } else if (isScore && related) {
    for (const kind of ['official', 'platform'] as const) {
      const scopes = related.jobScopes.filter((scope) => scope.sourceKind === kind);
      if (!scopes.length) continue;
      const provider = scopes.length === 1 ? scopes[0]?.provider : null;
      const mixedSources = scopes.length !== related.jobScopes.length;
      links.push({
        href: `/jobs?${new URLSearchParams({ source: kind, category: 'all', taskId: task.id, status: 'active,stale,closed', ...(profile ? { profile } : {}), ...(provider ? { provider } : {}) })}`,
        label: isBatchScore
          ? mixedSources
            ? `${kind === 'official' ? '官网' : '平台'}职位`
            : '职位'
          : mixedSources
            ? `查看本次${kind === 'official' ? '官网' : '平台'}评分职位`
            : '查看本次评分职位',
      });
    }
  }
  if (related?.profileId)
    links.push({
      href: `/my?tab=profile&profile=${encodeURIComponent(related.profileId)}`,
      label: '查看个人资料',
    });
  if (related?.researchId && !task.managementHref)
    links.push({ href: `/interview/research/${related.researchId}`, label: '查看研究详情' });
  return links.length ? (
    <>
      {links.map(({ href, label }) => (
        <ContextLink
          key={href}
          href={href}
          originParams={originParams}
          className="button-secondary"
        >
          {label}
        </ContextLink>
      ))}
    </>
  ) : null;
}

export function AgentRunDetailsDialog({
  run,
  openFromUrl = false,
}: Readonly<{ run: WebAgentRunSummary; openFromUrl?: boolean }>): ReactElement {
  const [manualOpen, setOpen] = useState(false);
  const open = manualOpen || openFromUrl;
  const [detail, setDetail] = useState<WebAgentRunDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const triggerReference = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open || detail) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void fetch(`/api/agent-runs/${run.id}`, { signal: controller.signal })
      .then(async (response) => {
        const body = (await response.json()) as {
          data?: WebAgentRunDetail;
          error?: { message?: string };
        };
        if (!response.ok || !body.data)
          throw new Error(body.error?.message ?? 'Agent 运行详情加载失败。');
        setDetail(body.data);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : 'Agent 运行详情加载失败。');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [detail, open, run.id]);

  return (
    <>
      <button
        ref={triggerReference}
        type="button"
        className={styles.trigger}
        data-record-details
        aria-haspopup="dialog"
        onClick={(event) => {
          if (!selectionClick(event)) setOpen(true);
        }}
      >
        {labelAgentKey(run.agentKey)}
      </button>
      {open ? (
        <DialogShell
          title="Agent 运行详情"
          wide
          returnFocusTo={triggerReference.current}
          onClose={() => {
            setOpen(false);
            const url = new URL(window.location.href);
            if (url.searchParams.get('agent') === run.id) {
              url.searchParams.delete('agent');
              window.history.replaceState(null, '', url.pathname + url.search + url.hash);
            }
          }}
        >
          <div className={styles.body}>
            <dl className="facts">
              <div>
                <dt>Agent</dt>
                <dd>{labelAgentKey(run.agentKey)}</dd>
              </div>
              <div>
                <dt>状态</dt>
                <dd>
                  <span className={`status status-${run.status}`}>
                    {labelStatus(agentRunStatusLabels, run.status)}
                  </span>
                </dd>
              </div>
              <div>
                <dt>时间</dt>
                <dd>
                  {time(run.startedAt)} / {time(run.finishedAt)}
                </dd>
              </div>
              <div>
                <dt>输入 / 输出 Token</dt>
                <dd>
                  {run.inputTokens ?? '—'} / {run.outputTokens ?? '—'}
                </dd>
              </div>
            </dl>
            {run.status === 'failed' &&
            (run.errorCategory === 'invalid_auth' || run.errorCategory === 'configuration') ? (
              <ContextLink
                href="/settings#settings-model"
                originParams={{ agent: run.id }}
                className="button-link"
              >
                AI 模型设置
              </ContextLink>
            ) : null}
            {detail ? (
              <AgentBillingDetails
                calls={detail.billingCalls}
                agentId={run.id}
                normallySingleRequest={agentNormallyUsesSingleRequest(detail.agentKey)}
                lastOutputFailure={
                  isOutputError(detail.errorCategory ?? '') ? detail.errorSummary : null
                }
                hasReportedUsage={(detail.inputTokens ?? 0) > 0 || (detail.outputTokens ?? 0) > 0}
              />
            ) : null}
            {loading || (!detail && !error) ? <p className="muted">正在加载调用详情……</p> : null}
            {error ? <p className="risk">{error}</p> : null}
            {detail && detail.toolCalls.length > 0 ? (
              <div className={dataTableStyles.scroll}>
                <table>
                  <caption>工具调用</caption>
                  <thead>
                    <tr>
                      <th>序号</th>
                      <th>工具</th>
                      <th>状态</th>
                      <th>错误</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.toolCalls.map((call) => (
                      <tr key={call.sequenceNumber}>
                        <td>{call.sequenceNumber}</td>
                        <td>
                          <TruncatedText value={call.toolKey} />
                        </td>
                        <td>{labelStatus(taskStatusLabels, call.status)}</td>
                        <td>
                          <TruncatedText value={call.errorSummary ?? '—'} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        </DialogShell>
      ) : null}
    </>
  );
}
