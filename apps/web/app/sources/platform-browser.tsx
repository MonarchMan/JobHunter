'use client';

import type {
  PlatformProviderKey,
  PlatformCommand,
} from '@jobhunter/recruitment/contracts/platform';
import { platformDefinitions, pluginMediaUrl } from '@jobhunter/recruitment/contracts/presentation';

import { useEffect, useRef, useState, type ReactElement, type SyntheticEvent } from 'react';
import type { WebPlatformSnapshot } from '@jobhunter/recruitment/platform-application/web-platforms';
import type { PlatformProgress } from '@jobhunter/recruitment/platform-application/platform-progress';
import { mutationHeaders } from '../../src/client/csrf.js';
import { ContextLink } from '../components/layout/context-navigation.js';
import { taskDetailHref } from '../../src/shared/context-navigation.js';
import styles from './boss-browser.module.css';
import { Icon } from '../components/ui-icon.js';
import { PlatformSelect } from './platform-select.js';
import { PluginMediaImage } from '../components/plugin-media.js';
import type { EditableSettings } from '@jobhunter/common/config/editable-settings';
import { useToast } from '../components/toast-provider.js';

const statusLabels: Record<string, string> = {
  connected: '已连接',
  available: '可浏览',
  disconnected: '未连接',
  unavailable: '连接不可用',
  access_blocked: '平台限制访问',
  rate_limited: '请求受限',
};

const skipLabels: Record<NonNullable<PlatformProgress['lastSkipReason']>, string> = {
  blocked_company: '屏蔽公司',
  excluded_title: '标题排除词',
  recruitment_category: '招聘类型',
  salary: '月薪范围',
  missing_company: '缺少公司身份',
  job_paused: '暂停招聘',
  detail_description_format: '正文解析失败',
};

/** 展示本轮主动发起的请求和本地处理量，不显示个人筛选内容。 */
function RequestStats({ progress }: { progress: PlatformProgress }): ReactElement | null {
  const { requests, reused, filtered, filterCounts, lastSkipReason } = progress;
  if (!requests && !reused && !filtered && !lastSkipReason) return null;
  return (
    <details className={styles.details}>
      <summary>采集统计</summary>
      {requests && (
        <p>
          列表请求 {requests.list} · 详情请求 {requests.detail} · 辅助导航 {requests.navigation}
          {requests.lastIntervalMs !== undefined &&
            ` · 最近请求间隔 ${String(requests.lastIntervalMs / 1000)} 秒`}
        </p>
      )}
      <p>
        复用详情 {reused ?? 0} 条 · 列表筛除 {filtered ?? 0} 条
        {lastSkipReason && ` · 最近跳过原因为${skipLabels[lastSkipReason]}`}
      </p>
      {filterCounts && (
        <p>
          {Object.entries(filterCounts)
            .map(
              ([reason, count]) =>
                `${skipLabels[reason as keyof typeof filterCounts]} ${String(count)} 条`,
            )
            .join(' · ')}
        </p>
      )}
    </details>
  );
}

/** 平台工作区：页面只轮询本地状态，所有上游请求由显式操作驱动。 */
export function PlatformBrowser({
  enabledProviders,
  initial,
  provider,
  requestIntervalMs,
  defaultRequestIntervalMs,
}: {
  readonly enabledProviders: readonly PlatformProviderKey[];
  readonly initial: WebPlatformSnapshot;
  readonly provider: PlatformProviderKey;
  readonly requestIntervalMs: number | null;
  readonly defaultRequestIntervalMs: number;
}): ReactElement {
  const { label, entryUrl: website } = platformDefinitions[provider];
  const endpoint = `/api/platforms/${provider}`;
  const [state, setState] = useState(initial);
  const [portFile, setPortFile] = useState('');
  const initialInterval = requestIntervalMs === null ? '' : String(requestIntervalMs / 1000);
  const [requestInterval, setRequestInterval] = useState(initialInterval);
  const [savedRequestInterval, setSavedRequestInterval] = useState(initialInterval);
  const [consent, setConsent] = useState(false);
  const [verifiedTaskId, setVerifiedTaskId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [readError, setReadError] = useState(false);
  const [fieldError, setFieldError] = useState<'portFile' | null>(null);
  const portInput = useRef<HTMLInputElement>(null);
  const intent = useRef<{ command: PlatformCommand; idempotencyToken: string } | null>(null);
  const { showToast } = useToast();
  const submitting = useRef(false);
  const lifetime = useRef<{ signal: AbortSignal; refresh: () => void } | null>(null);
  const mutationVersion = useRef(0);
  const generation = state.connection?.generation;
  const progress = state.task?.progress;
  const stageLabels = {
    connect: '连接初始化',
    list: '读取列表',
    detail: '校验详情',
    save: '保存职位',
    complete: '批次完成',
  };
  const active = state.task?.status === 'pending' || state.task?.status === 'running';
  const usable =
    state.connection?.status === 'connected' || state.connection?.status === 'available';
  // 日常获取会释放本轮窗口。成功记录仍属于当前代次，不能当作用户主动断开。
  const roundComplete =
    state.connection?.status === 'disconnected' &&
    state.task?.status === 'succeeded' &&
    state.batch?.status === 'available' &&
    progress?.stage === 'complete';
  // 恢复必须由用户发起。验证确认仅对原中断任务有效，发布新任务后立即隐藏旧断点。
  const checkpoint = active ? undefined : state.resume;
  const disabled =
    !!state.extensionDisabled || busy || active || readError || intent.current !== null;
  // 末页只约束仍打开的会话。关闭窗口后可沿用同页授权，由用户发起下一轮。
  const acquireDisabled =
    disabled ||
    !!state.profileSearch?.error ||
    (!usable && !consent) ||
    (!!checkpoint?.restriction && verifiedTaskId !== checkpoint.taskId) ||
    (usable && state.batch?.hasMore === false);
  const frozen =
    !usable &&
    !!generation &&
    (state.connection?.status === 'access_blocked' ||
      state.connection?.status === 'rate_limited' ||
      (state.connection?.status === 'unavailable' && progress?.stage !== 'connect'));

  useEffect(() => {
    // 1、串行轮询本地数据库；卸载中止请求，不自动触发采集或连接。
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let refreshing = false;
    let delay = 3000;
    const cancelled = (): boolean => controller.signal.aborted;
    const hidden = (): boolean => document.hidden;
    const refresh = async (): Promise<void> => {
      if (hidden() || cancelled() || refreshing) return;
      clearTimeout(timer);
      refreshing = true;
      const version = mutationVersion.current;
      try {
        const response = await fetch(endpoint, {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
        });
        if (!response.ok) throw new Error('state unavailable');
        const result = (await response.json()) as { data: WebPlatformSnapshot };
        if (!cancelled() && version === mutationVersion.current && !submitting.current) {
          const next = result.data;
          const running = next.task?.status === 'pending' || next.task?.status === 'running';
          delay = running ? 3000 : Math.min(delay * 2, 30_000);
          setState((previous) =>
            JSON.stringify(previous) === JSON.stringify(next) ? previous : next,
          );
          setReadError(false);
        }
      } catch {
        if (!cancelled() && version === mutationVersion.current) {
          delay = 3000;
          setReadError(true);
        }
      } finally {
        refreshing = false;
        if (!cancelled() && !hidden()) timer = setTimeout(() => void refresh(), delay);
      }
    };
    // 提交与恢复可见共用同一个轮询循环，任务结束时不额外发起第二次查询。
    const resume = (): void => {
      clearTimeout(timer);
      delay = 3000;
      if (!document.hidden) void refresh();
    };
    lifetime.current = { signal: controller.signal, refresh: resume };
    document.addEventListener('visibilitychange', resume);
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [endpoint]);

  /** 提交结果不明时保留同一令牌，恢复确认不能重复创建任务。 */
  const submit = async (command?: PlatformCommand): Promise<void> => {
    if (submitting.current) return;
    // 1、四平台日常动作由 Worker 读取默认资料；页面不复制关键词形成另一份真相。
    if (command?.action === 'connect' || command?.action === 'acquire')
      command = { ...command, profileSearch: true };
    setFieldError(null);
    const session = lifetime.current;
    if (!session || session.signal.aborted) return;
    const { signal } = session;
    const cancelled = (): boolean => signal.aborted;
    submitting.current = true;
    mutationVersion.current++;
    setBusy(true);
    setError('');
    // 2、只有新的明确操作才生成令牌；网络失败后的确认复用旧输入。
    intent.current ??= command ? { command, idempotencyToken: crypto.randomUUID() } : null;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: await mutationHeaders(),
        body: JSON.stringify(intent.current),
        signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      });
      const result = (await response.json()) as {
        data?: { taskId: string };
        error?: { message: string };
      };
      if (cancelled()) return;
      if (response.status === 400 || response.status === 403) {
        intent.current = null;
        setError(result.error?.message ?? '请求无效，请检查输入。');
        return;
      }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? '提交结果未知。');
      intent.current = null;
      const taskId = result.data.taskId;
      setVerifiedTaskId(null);
      mutationVersion.current++;
      setState((previous) => ({
        ...previous,
        task: { id: taskId, status: 'pending', error: null },
      }));
      session.refresh();
    } catch {
      if (!cancelled()) setError('未能确认提交结果。请使用“确认上次提交”，不会重复创建任务。');
    } finally {
      submitting.current = false;
      if (!cancelled()) setBusy(false);
    }
  };

  /** 显式同意后发布连接动作，不从浏览器配置目录扫描凭据。 */
  const connect = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    // 3、应用拥有字段校验；错误保留草稿并聚焦首个无效字段。
    if (!/^(\/|[a-zA-Z]:[\\/]).*[/\\]DevToolsActivePort$/.test(portFile.trim())) {
      setFieldError('portFile');
      portInput.current?.focus();
      return;
    }
    setFieldError(null);
    if (consent && !disabled) void submit({ action: 'connect', portFile: portFile.trim() });
  };

  /** 仅保存当前平台的覆盖值，不触发浏览器连接或职位采集。 */
  const saveInterval = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy || requestInterval === savedRequestInterval) return;
    setBusy(true);
    try {
      const response = await fetch('/api/settings/runtime', {
        method: 'PATCH',
        headers: await mutationHeaders(),
        body: JSON.stringify({
          group: 'providerIntervals',
          intervals: {
            [provider]:
              requestInterval.trim() === '' ? null : Math.round(Number(requestInterval) * 1000),
          },
        }),
        signal: lifetime.current?.signal ?? null,
      });
      const body = (await response.json()) as {
        data?: EditableSettings;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) throw new Error(body.error?.message ?? '请求间隔保存失败。');
      const saved = body.data.providerIntervals[provider];
      const next = saved === undefined ? '' : String(saved / 1000);
      setRequestInterval(next);
      setSavedRequestInterval(next);
      showToast('平台请求间隔已保存，重启后生效。');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '请求间隔保存失败。', 'error');
    } finally {
      setBusy(false);
    }
  };

  const connectionConsent = (
    <label className={styles.consent}>
      <input
        type="checkbox"
        checked={consent}
        disabled={disabled}
        onChange={(event) => {
          setConsent(event.target.checked);
        }}
      />
      允许自动连接本机浏览器，创建平台专用页并使用登录态
    </label>
  );

  const workspace = (
    <section className={styles.workspace} aria-labelledby={`${provider}-title`}>
      <header className={styles.header}>
        <div className={styles.title}>
          <PluginMediaImage
            className={styles.logo}
            src={pluginMediaUrl(`platform.${provider}`)}
            alt=""
            width={32}
            height={32}
          />
          <h2 id={`${provider}-title`}>{label}</h2>
          <span
            className={styles.status}
            role="status"
            data-state={usable || roundComplete ? 'available' : state.connection?.status}
          >
            {state.extensionDisabled
              ? '扩展已禁用'
              : roundComplete
                ? '本轮完成'
                : statusLabels[state.connection?.status ?? 'disconnected']}
          </span>
        </div>
        <a className={styles.link} href={website} target="_blank" rel="noreferrer noopener">
          平台官网 <Icon name="external" size={14} />
        </a>
      </header>
      <div className={styles.body}>
        {state.profileSearch?.error && (
          <p role="alert" className={styles.error}>
            {state.profileSearch.error}
          </p>
        )}
        {checkpoint && (
          <div className={styles.consent} id={`${provider}-checkpoint`}>
            第 {checkpoint.batchNumber} 批中断（共 {checkpoint.batchLimit} 批）
          </div>
        )}
        {!usable && connectionConsent}
        {checkpoint?.restriction && (
          <label className={styles.consent}>
            <input
              type="checkbox"
              checked={verifiedTaskId === checkpoint.taskId}
              disabled={disabled}
              onChange={(event) => {
                setVerifiedTaskId(event.target.checked ? checkpoint.taskId : null);
              }}
            />
            {checkpoint.restriction === 'rate_limited'
              ? '我已确认平台解除限流'
              : '我已在平台完成短信或安全验证'}
          </label>
        )}
        <div className={styles.actions}>
          <button
            type="button"
            className="button-primary"
            disabled={acquireDisabled}
            onClick={() =>
              void submit(
                frozen
                  ? { action: 'connect' }
                  : {
                      action: 'acquire',
                      generation: generation ?? null,
                    },
              )
            }
          >
            {frozen ? '重新连接' : '获取职位'}
          </button>
          {checkpoint && (
            <button
              type="button"
              className="button-secondary"
              aria-describedby={`${provider}-checkpoint`}
              disabled={acquireDisabled}
              onClick={() =>
                void submit({
                  action: 'acquire',
                  generation: generation ?? null,
                  profileSearch: true,
                  reconnect: true,
                  resumeFromTaskId: checkpoint.taskId,
                })
              }
            >
              从断点恢复
            </button>
          )}
          <ContextLink
            className="button-secondary"
            href={`/jobs?source=platform&provider=${provider}`}
          >
            查看平台职位
          </ContextLink>
        </div>
        {readError && (
          <p className={styles.error} role="alert">
            本地状态读取失败，操作暂时禁用；正在重新读取，不会请求招聘平台。
          </p>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}{' '}
            {intent.current && (
              <button
                type="button"
                className="button-secondary"
                disabled={busy || readError}
                onClick={() => void submit()}
              >
                确认上次提交
              </button>
            )}
          </p>
        )}
      </div>
      {(state.task ?? state.batch) && (
        <section className={styles.results} aria-label="采集记录">
          <div className={styles.fieldHeader}>
            <h3>{active ? '本次采集' : '最近记录'}</h3>
            <ContextLink
              className={styles.link}
              href={
                state.task
                  ? taskDetailHref(state.task.id)
                  : `/tasks?range=all&type=platform.${provider}`
              }
            >
              {active ? '查看任务或取消' : '查看任务'} <Icon name="chevronRight" size={14} />
            </ContextLink>
          </div>
          <div role="status">
            {active && <p>{progress ? stageLabels[progress.stage] : '等待执行'}</p>}
            {!!progress?.replayedBatches && <p>已复核列表 {progress.replayedBatches} 批</p>}
            {state.task?.status === 'cancelled' && <p>任务已取消</p>}
            {state.task?.error && <p className={styles.error}>{state.task.error}</p>}
            {(progress ?? (!active && state.batch)) && (
              <dl className={styles.metrics}>
                <div>
                  <dt>批次</dt>
                  <dd>
                    {progress?.batchNumber ?? '—'}
                    {progress?.batchLimit && <small> / {progress.batchLimit}</small>}
                  </dd>
                </div>
                <div>
                  <dt>已处理</dt>
                  <dd>
                    {progress?.processed ?? '—'}
                    {progress?.total != null && <small> / {progress.total}</small>}
                  </dd>
                </div>
                <div>
                  <dt>
                    {!progress && state.task?.status !== 'succeeded' ? '上次成功入库' : '已入库'}
                  </dt>
                  <dd>{progress?.saved ?? state.batch?.savedCount ?? '—'}</dd>
                </div>
              </dl>
            )}
            {progress &&
              (progress.skipped > 0 || !!progress.skippedPaused || progress.skippedParse) && (
                <p>
                  {[
                    progress.skipped > 0 && `缺少公司身份 ${String(progress.skipped)} 条`,
                    !!progress.skippedPaused && `暂停招聘 ${String(progress.skippedPaused)} 条`,
                    progress.skippedParse &&
                      `正文解析失败 ${String(progress.skippedParse.count)} 条（最近职位 ${progress.skippedParse.externalJobId}）`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            {!active && state.batch?.hasMore === false && (
              <p>{roundComplete ? '本轮已到末页' : '已到末页'}</p>
            )}
            {!active && state.batch?.capacityReached && <p>已达会话上限，下次从首页获取</p>}
          </div>
          {progress && <RequestStats progress={progress} />}
          {progress?.failure && (
            <details className={styles.details}>
              <summary>{state.task?.historical ? '上次失败诊断' : '失败诊断'}</summary>
              <p>
                停止阶段：{stageLabels[progress.stage]} · 类别：{progress.failure.category}
                {progress.failure.evidence?.httpStatus &&
                  ` · HTTP ${String(progress.failure.evidence.httpStatus)}`}
                {progress.failure.businessCode !== null &&
                  ` · 业务码：${String(progress.failure.businessCode)}`}
                {progress.failure.reason && ` · 原因码：${progress.failure.reason}`}
              </p>
              {progress.currentExternalJobId && (
                <p>
                  职位 ID：<code>{progress.currentExternalJobId}</code>
                </p>
              )}
              {progress.detailStartedAt !== undefined && (
                <p>
                  读取时间：
                  {new Date(progress.detailStartedAt).toLocaleString('zh-CN', {
                    timeZone: 'Asia/Shanghai',
                  })}
                </p>
              )}
              {progress.failure.evidence && (
                <code>{JSON.stringify(progress.failure.evidence)}</code>
              )}
              <p>
                任务编号：<code>{state.task?.id}</code>
              </p>
            </details>
          )}
        </section>
      )}
      <footer className={styles.footer}>
        <details className={styles.details}>
          <summary>高级连接设置</summary>
          {usable && connectionConsent}
          <form
            className={styles.form}
            onSubmit={(event) => {
              void saveInterval(event);
            }}
          >
            <label>
              请求间隔（秒）
              <input
                type="number"
                min={0}
                max={60}
                step="0.001"
                value={requestInterval}
                placeholder={`跟随默认（${String(defaultRequestIntervalMs / 1000)} 秒）`}
                disabled={busy}
                onChange={(event) => {
                  setRequestInterval(event.target.value);
                }}
              />
            </label>
            <button
              className="button-secondary"
              type="submit"
              disabled={busy || requestInterval === savedRequestInterval}
            >
              保存请求间隔
            </button>
          </form>
          <p id={`${provider}-help`}>自动连接失败时，可指定浏览器调试文件。</p>
          <form
            noValidate
            onSubmit={connect}
            className={styles.form}
            aria-describedby={`${provider}-help`}
          >
            <label>
              调试描述文件绝对路径
              <input
                ref={portInput}
                aria-invalid={fieldError === 'portFile'}
                aria-describedby={fieldError === 'portFile' ? `${provider}-path-error` : undefined}
                required
                value={portFile}
                onChange={(event) => {
                  setPortFile(event.target.value);
                }}
                placeholder="…/DevToolsActivePort"
                disabled={busy || active}
              />
            </label>
            {fieldError === 'portFile' && (
              <p id={`${provider}-path-error`} role="alert">
                请输入以 DevToolsActivePort 结尾的绝对文件路径。
              </p>
            )}
            <button
              className="button-primary"
              disabled={disabled || !consent || !!state.profileSearch?.error}
              type="submit"
            >
              {usable ? '重新连接' : '连接浏览器'}
            </button>
          </form>
          <div className={styles.actions}>
            {usable && (
              <button
                type="button"
                className="button-secondary"
                disabled={disabled || !!state.profileSearch?.error || !consent}
                onClick={() => void submit({ action: 'connect' })}
              >
                按当前资料重新连接
              </button>
            )}
            <button
              type="button"
              className="button-secondary"
              disabled={disabled || !generation || state.connection?.status === 'disconnected'}
              onClick={() => {
                if (generation) void submit({ action: 'disconnect', generation });
              }}
            >
              断开连接
            </button>
          </div>
        </details>
      </footer>
    </section>
  );
  return (
    <>
      <div className={styles.platformToolbar}>
        <div className={styles.keywords}>
          <strong>意向岗位</strong>
          {state.profileSearch?.keywords.length
            ? state.profileSearch.keywords.map((keyword) => <span key={keyword}>{keyword}</span>)
            : '尚未填写具体岗位'}
        </div>
        <PlatformSelect active={provider} enabledProviders={enabledProviders} />
      </div>
      {workspace}
    </>
  );
}
