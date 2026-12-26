'use client';

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import type {
  EditableSettings,
  RuntimeSettingChange,
} from '@jobhunter/common/config/editable-settings';
import type { PlatformRetentionResult } from '@jobhunter/recruitment/platform-application/platform-retention';
import type { CleanupTaskPolicy } from '@jobhunter/common/operations/cleanup-handler';
import type { BackupListView } from '@jobhunter/common/operations/backup-service';
import type { SettingsOverview } from '../../src/server/settings-runtime.js';
import type { SystemCleanupPreview } from '../../src/server/settings-runtime.js';
import { mutationHeaders } from '../../src/client/csrf.js';
import { SelectField } from '../components/forms/select-field.js';
import { useToast } from '../components/toast-provider.js';
import { useSettingsForm } from './settings-save.js';
import { PreferenceToggle } from './preference-toggle.js';
import styles from './settings-details.module.css';
import layout from './settings.module.css';
import workflowStyles from './workflow-settings.module.css';

const endpoint = '/api/settings/runtime';
const defaultRetentionDays = '30';
const browsers = [
  { value: 'auto', label: '自动选择' },
  { value: 'chrome', label: 'Chrome' },
  { value: 'edge', label: 'Edge' },
];

/** 设置写操作共用同源令牌和服务端错误摘要。 */
async function changeSettings<T>(
  method: 'PATCH' | 'POST',
  payload: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(endpoint, {
    method,
    ...(signal ? { signal } : {}),
    headers: await mutationHeaders(),
    body: JSON.stringify(payload),
  });
  const body = (await response.json()) as { data: T; error?: { message: string } };
  if (!response.ok) throw new Error(body.error?.message ?? '操作失败，请重试。');
  return body.data;
}

/** 用可访问的字段集区分运行配置和独立维护操作。 */
function Group({
  id,
  title,
  disabled,
  children,
}: {
  id?: string;
  title: string;
  disabled?: boolean;
  children: ReactNode;
}): ReactElement {
  const titleId = useId();
  return (
    <div
      id={id}
      className={[workflowStyles.group, styles.runtimeGroup].join(' ')}
      role="group"
      aria-labelledby={titleId}
      inert={disabled}
    >
      <h3 id={titleId}>{title}</h3>
      <div className={workflowStyles.controls}>{children}</div>
    </div>
  );
}

/** 每组只比较自己的输入。保存成功后按服务端结果回填，密钥始终回填为空。 */
function useRuntimeGroup<T extends Record<string, string>>(
  title: string,
  initial: EditableSettings,
  read: (settings: EditableSettings) => T,
  encode: (draft: T) => RuntimeSettingChange,
): {
  form: ReturnType<typeof useSettingsForm>;
  draft: T;
  update: (fields: Partial<T>) => void;
  saved: EditableSettings;
} {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(() => read(initial));
  const baseline = read(saved);
  const dirty = Object.keys(draft).some((key) => draft[key] !== baseline[key]);
  const form = useSettingsForm(
    title,
    dirty,
    async () => {
      const result = await changeSettings<EditableSettings>('PATCH', encode(draft));
      setSaved(result);
      setDraft(read(result));
    },
    true,
  );
  return {
    form,
    draft,
    update(fields) {
      setDraft((previous) => ({ ...previous, ...fields }));
    },
    saved,
  };
}

/** 运行设置统一保存，浏览器检测与模型草稿测试单独执行。 */
function RuntimePreferences({ initial }: { initial: EditableSettings }): ReactElement {
  const official = useRuntimeGroup(
    '公司官网采集',
    initial,
    (value) => ({ seconds: String(value.officialIntervalMs / 1000) }),
    ({ seconds }) => ({
      group: 'officialCollection',
      intervalMs: Math.round(Number(seconds) * 1000),
    }),
  );
  const collection = useRuntimeGroup(
    '平台采集',
    initial,
    (value) => ({ batches: String(value.batches), seconds: String(value.intervalMs / 1000) }),
    ({ batches, seconds }) => ({
      group: 'collection',
      batches: Number(batches),
      intervalMs: Math.round(Number(seconds) * 1000),
    }),
  );
  const connection = useRuntimeGroup(
    '浏览器连接',
    initial,
    (value) => ({ browser: value.browser }),
    ({ browser }) => ({ group: 'browser', browser }),
  );
  const model = useRuntimeGroup(
    'AI 模型',
    initial,
    (value) => ({ baseUrl: value.baseUrl, model: value.model, apiKey: '' }),
    (fields) => ({ group: 'model', ...fields }),
  );
  const worker = useRuntimeGroup(
    '后台任务并发',
    initial,
    (value) => ({ concurrency: String(value.concurrency) }),
    ({ concurrency }) => ({ group: 'worker', concurrency: Number(concurrency) }),
  );
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const run = async (action: () => Promise<string>): Promise<void> => {
    setBusy(true);
    try {
      showToast(await action());
    } catch (error) {
      showToast(error instanceof Error ? error.message : '操作失败。', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section id="settings-runtime" className={layout.settingsPanel} aria-labelledby="runtime-title">
      <div className={layout.sectionHeading}>
        <h2 id="runtime-title" className={layout.panelTitle}>
          运行设置
        </h2>
      </div>
      <div className={[styles.groupList, workflowStyles.settingsForm].join(' ')}>
        <Group title="公司官网采集">
          <form {...official.form} className={workflowStyles.schedule}>
            <label>
              最小请求间隔（秒）
              <input
                name="officialSeconds"
                type="number"
                required
                min={0}
                max={60}
                step="0.001"
                value={official.draft.seconds}
                onChange={(e) => {
                  official.update({ seconds: e.target.value });
                }}
              />
            </label>
            <p className={workflowStyles.fieldHelp}>各渠道独立计时，填 0 沿用渠道默认间隔。</p>
          </form>
        </Group>
        <Group title="平台采集">
          <form {...collection.form} className={workflowStyles.schedule}>
            <label>
              每次采集批数
              <input
                name="batches"
                type="number"
                required
                min={1}
                max={20}
                value={collection.draft.batches}
                onChange={(e) => {
                  collection.update({ batches: e.target.value });
                }}
              />
            </label>
            <label>
              默认请求间隔（秒）
              <input
                name="seconds"
                type="number"
                required
                min={0}
                max={60}
                step="0.001"
                value={collection.draft.seconds}
                onChange={(e) => {
                  collection.update({ seconds: e.target.value });
                }}
              />
            </label>
            <p className={workflowStyles.fieldHelp}>
              填 0 表示不额外等待。已单独配置间隔的平台使用专属值。
            </p>
          </form>
        </Group>
        <Group title="浏览器连接">
          <form {...connection.form} className={workflowStyles.schedule}>
            <label>
              平台连接浏览器
              <SelectField
                name="browser"
                label="平台连接浏览器"
                value={connection.draft.browser}
                options={browsers}
                compact
                disabled={busy}
                onValueChange={(v) => {
                  connection.update({ browser: v as EditableSettings['browser'] });
                }}
              />
            </label>
            <div className="inline-actions">
              <button
                type="button"
                disabled={busy}
                className="button-secondary"
                onClick={() =>
                  void run(async () => {
                    const result = await changeSettings<{ detected: boolean }>('POST', {
                      action: 'browser',
                      browser: connection.draft.browser,
                    });
                    if (!result.detected)
                      throw new Error('未找到调试文件，请在所选浏览器开启本机远程调试。');
                    return '已找到调试文件，连接时由浏览器确认授权。';
                  })
                }
              >
                检测浏览器
              </button>
            </div>
          </form>
        </Group>
        <Group id="settings-model" title="AI 模型">
          <form {...model.form} className={[styles.modelFields, workflowStyles.schedule].join(' ')}>
            <label>
              服务地址
              <input
                name="baseUrl"
                type="url"
                value={model.draft.baseUrl}
                onChange={(e) => {
                  model.update({ baseUrl: e.target.value });
                }}
                required
              />
            </label>
            <label>
              模型名称
              <input
                name="model"
                value={model.draft.model}
                onChange={(e) => {
                  model.update({ model: e.target.value });
                }}
              />
            </label>
            <label>
              API 密钥
              <input
                name="apiKey"
                type="password"
                autoComplete="new-password"
                placeholder={model.saved.hasKey ? '已设置，留空保留' : '输入密钥'}
                value={model.draft.apiKey}
                onChange={(e) => {
                  model.update({ apiKey: e.target.value });
                }}
              />
            </label>
            <div className="inline-actions">
              <button
                type="button"
                disabled={busy}
                className="button-secondary"
                onClick={() =>
                  void run(async () => {
                    await changeSettings('POST', { action: 'model', ...model.draft });
                    return '模型连接成功：' + model.draft.model.trim();
                  })
                }
              >
                连接测试
              </button>
            </div>
          </form>
        </Group>
        <Group title="后台任务并发">
          <form {...worker.form} className={workflowStyles.schedule}>
            <label>
              同时运行的网络任务上限
              <input
                name="concurrency"
                type="number"
                required
                min={1}
                max={32}
                value={worker.draft.concurrency}
                onChange={(e) => {
                  worker.update({ concurrency: e.target.value });
                }}
              />
            </label>
          </form>
        </Group>
      </div>
    </section>
  );
}

/** 预览直接读取本次请求结果，仅轮询后台维护任务，离开页面时停止等待。 */
async function runMaintenance(
  command:
    | { action: 'preview'; days: number }
    | { action: 'enable'; token: string }
    | { action: 'cleanupPreview'; policy: CleanupTaskPolicy }
    | { action: 'cleanupConfirm'; confirmationToken: string }
    | { action: 'disable' | 'create' | 'verify' },
  signal: AbortSignal,
): Promise<
  | PlatformRetentionResult
  | { createdAt: string; directory?: string }
  | SystemCleanupPreview
  | { deleted: number; bytes: number }
> {
  signal.throwIfAborted();
  if (command.action === 'preview' || command.action === 'cleanupPreview') {
    const preview = await changeSettings<PlatformRetentionResult | SystemCleanupPreview>(
      'POST',
      command,
      signal,
    );
    signal.throwIfAborted();
    return preview;
  }
  const { taskId } = await changeSettings<{ taskId: string }>('POST', {
    ...command,
    requestId: crypto.randomUUID(),
  });
  for (;;) {
    const response = await fetch(endpoint + '?task=' + taskId, { cache: 'no-store', signal });
    if (!response.ok) throw new Error('无法读取任务状态，请到任务页查看结果。');
    const { data } = (await response.json()) as {
      data: {
        status: string;
        result:
          | PlatformRetentionResult
          | { createdAt: string; directory?: string }
          | { deleted: number; bytes: number }
          | null;
      };
    };
    signal.throwIfAborted();
    if (data.status === 'succeeded' && data.result) return data.result;
    if (data.status !== 'pending' && data.status !== 'running')
      throw new Error('任务未完成，请到任务页查看原因。');
    await new Promise<void>((resolve) => setTimeout(resolve, 1000));
  }
}

/** 等待结果时区分预览、实际清理和备份。 */
const maintenanceProgress = {
  cleanupPreview: '正在预览清理范围…',
  cleanupConfirm: '正在清理…',
  preview: '正在预览保留范围…',
  create: '正在备份…',
  verify: '正在校验备份…',
};

/** 预览与备份独立执行；清理开关和天数随统一保存生效。 */
function Maintenance({ initial }: { initial: SettingsOverview }): ReactElement {
  const [retention, setRetention] = useState(initial.retention);
  const [enabled, setEnabled] = useState(initial.retention.enabled);
  const [days, setDays] = useState(
    initial.retention.enabled
      ? String(initial.retention.policy.retentionDays)
      : defaultRetentionDays,
  );
  const [latest, setLatest] = useState(initial.latest);
  const [preview, setPreview] = useState<PlatformRetentionResult | null>(null);
  const [cleanupPolicy, setCleanupPolicy] = useState(initial.cleanupPolicy);
  const [cleanupDays, setCleanupDays] = useState({
    sourceDetailsDays: String(initial.cleanupPolicy.sourceDetailsDays),
    observationsDays: String(initial.cleanupPolicy.observationsDays),
    failedAgentRunsDays: String(initial.cleanupPolicy.failedAgentRunsDays),
  });
  const [cleanupPreview, setCleanupPreview] = useState<SystemCleanupPreview | null>(null);
  const [backups, setBackups] = useState(initial.backups);
  const [restoreBackup, setRestoreBackup] = useState<BackupListView | null>(null);
  const restoreTrigger = useRef<HTMLButtonElement>(null);
  const restoreGuide = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<keyof typeof maintenanceProgress | null>(null);
  const busy = pending !== null;
  const { showToast } = useToast();
  const lifetime = useRef<AbortController | null>(null);
  const independentTask = useRef<Promise<void> | null>(null);

  // 恢复操作只展示预检指引，长列表下应将焦点移至对应命令。
  useLayoutEffect(() => {
    if (restoreBackup) restoreGuide.current?.focus();
  }, [restoreBackup]);
  const closeRestoreGuide = (): void => {
    setRestoreBackup(null);
    restoreTrigger.current?.focus();
  };
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => {
      controller.abort();
    };
  }, []);
  const form = useSettingsForm(
    '平台职位保留',
    enabled !== retention.enabled || (enabled && Number(days) !== retention.policy.retentionDays),
    async () => {
      const signal = lifetime.current?.signal;
      if (!signal) throw new Error('页面尚未就绪，请重试。');
      // 1、等手动预览完成，再按当前草稿获取令牌，避免维护任务互相冲突或复用过期令牌。
      await independentTask.current;
      let result: Awaited<ReturnType<typeof runMaintenance>>;
      if (enabled) {
        const scope = await runMaintenance({ action: 'preview', days: Number(days) }, signal);
        if (!('confirmationToken' in scope) || !scope.confirmationToken)
          throw new Error('无法确认清理范围，请重试。');
        result = await runMaintenance({ action: 'enable', token: scope.confirmationToken }, signal);
      } else {
        result = await runMaintenance({ action: 'disable' }, signal);
      }
      // 2、仅在任务完成后更新保存基准；失败时保留草稿。
      if (!('enabled' in result)) throw new Error('未收到清理设置，请重试。');
      setRetention({ enabled: result.enabled, policy: result.policy });
      setEnabled(result.enabled);
      setDays(result.enabled ? String(result.policy.retentionDays) : defaultRetentionDays);
      setPreview(null);
    },
  );
  const cleanupDraft = {
    sourceDetailsDays: Number(cleanupDays.sourceDetailsDays),
    observationsDays: Number(cleanupDays.observationsDays),
    failedAgentRunsDays: Number(cleanupDays.failedAgentRunsDays),
  };
  const cleanupForm = useSettingsForm(
    '系统数据清理',
    (Object.keys(cleanupDraft) as (keyof CleanupTaskPolicy)[]).some(
      (key) => cleanupDraft[key] !== cleanupPolicy[key],
    ),
    async () => {
      await independentTask.current;
      const saved = await changeSettings<CleanupTaskPolicy>('PATCH', {
        group: 'cleanupPolicy',
        policy: cleanupDraft,
      });
      setCleanupPolicy(saved);
      setCleanupDays({
        sourceDetailsDays: String(saved.sourceDetailsDays),
        observationsDays: String(saved.observationsDays),
        failedAgentRunsDays: String(saved.failedAgentRunsDays),
      });
      setCleanupPreview(null);
    },
  );
  const submit = (action: 'create' | 'verify' | 'preview' | 'cleanupPreview'): void => {
    const signal = lifetime.current?.signal;
    if (!signal || independentTask.current) return;
    setPending(action);
    if (action === 'preview') setPreview(null);
    if (action === 'cleanupPreview') setCleanupPreview(null);
    independentTask.current = runMaintenance(
      action === 'preview'
        ? { action, days: Number(days) }
        : action === 'cleanupPreview'
          ? { action, policy: cleanupDraft }
          : { action },
      signal,
    )
      .then((result) => {
        if ('createdAt' in result) {
          setLatest(result.createdAt);
          if (action === 'create' && result.directory) {
            const directory = result.directory;
            setBackups((current) => [
              {
                directory,
                createdAt: result.createdAt,
                artifactCount: null,
                totalArtifactBytes: null,
                manifestValid: true,
              },
              ...current.filter((item) => item.directory !== directory),
            ]);
          }
          showToast(action === 'create' ? '备份已完成。' : '最近备份校验通过。');
        } else if ('kind' in result) setCleanupPreview(result);
        else if ('enabled' in result) setPreview(result);
      })
      .catch((error: unknown) => {
        if (!signal.aborted) {
          showToast(error instanceof Error ? error.message : '提交失败。', 'error');
        }
      })
      .finally(() => {
        independentTask.current = null;
        if (!signal.aborted) setPending(null);
      });
  };
  const confirmCleanup = (): void => {
    const signal = lifetime.current?.signal;
    if (!signal || !cleanupPreview || independentTask.current) return;
    setPending('cleanupConfirm');
    independentTask.current = runMaintenance(
      { action: 'cleanupConfirm', confirmationToken: cleanupPreview.confirmationToken },
      signal,
    )
      .then((result) => {
        if (!('deleted' in result)) throw new Error('未收到清理结果，请到任务页查看。');
        setCleanupPreview(null);
        showToast(`系统数据清理完成，共删除 ${String(result.deleted)} 项。`);
      })
      .catch((error: unknown) => {
        if (!signal.aborted) {
          showToast(error instanceof Error ? error.message : '提交失败。', 'error');
        }
      })
      .finally(() => {
        independentTask.current = null;
        if (!signal.aborted) setPending(null);
      });
  };
  const cleanupCount = cleanupPreview
    ? Object.values(cleanupPreview.counts).reduce((sum, count) => sum + count, 0)
    : 0;
  return (
    <section
      id="settings-maintenance"
      className={layout.settingsPanel}
      aria-labelledby="maintenance-title"
    >
      <div className={layout.sectionHeading}>
        <h2 className={layout.panelTitle} id="maintenance-title">
          数据管理
        </h2>
        <span role="status" className="sr-only">
          {pending && maintenanceProgress[pending]}
        </span>
      </div>
      <div className={[styles.groupList, workflowStyles.settingsForm].join(' ')}>
        <Group title="系统数据清理" disabled={busy || cleanupForm.inert}>
          <form
            {...cleanupForm}
            className={[styles.compactFields, workflowStyles.schedule].join(' ')}
          >
            <label>
              来源详情保留天数
              <input
                type="number"
                min={1}
                max={3650}
                step={1}
                required
                value={cleanupDays.sourceDetailsDays}
                onChange={(event) => {
                  setCleanupDays((current) => ({
                    ...current,
                    sourceDetailsDays: event.target.value,
                  }));
                  setCleanupPreview(null);
                }}
              />
            </label>
            <label>
              观察记录保留天数
              <input
                type="number"
                min={1}
                max={3650}
                step={1}
                required
                value={cleanupDays.observationsDays}
                onChange={(event) => {
                  setCleanupDays((current) => ({
                    ...current,
                    observationsDays: event.target.value,
                  }));
                  setCleanupPreview(null);
                }}
              />
            </label>
            <label>
              失败 Agent 数据保留天数
              <input
                type="number"
                min={1}
                max={3650}
                step={1}
                required
                value={cleanupDays.failedAgentRunsDays}
                onChange={(event) => {
                  setCleanupDays((current) => ({
                    ...current,
                    failedAgentRunsDays: event.target.value,
                  }));
                  setCleanupPreview(null);
                }}
              />
            </label>
          </form>
          <div className="inline-actions">
            <button
              className="button-secondary"
              type="button"
              onClick={() => {
                if (cleanupForm.ref.current?.reportValidity()) submit('cleanupPreview');
              }}
            >
              {pending === 'cleanupPreview' ? maintenanceProgress.cleanupPreview : '预览系统清理'}
            </button>
            {cleanupPreview && (
              <button className="button-secondary" type="button" onClick={confirmCleanup}>
                {pending === 'cleanupConfirm'
                  ? maintenanceProgress.cleanupConfirm
                  : `确认清理 ${String(cleanupCount)} 项`}
              </button>
            )}
          </div>
          {cleanupPreview && (
            <p role="status" className={styles.retentionPreview}>
              来源详情 {cleanupPreview.counts.source_detail} 项，观察记录{' '}
              {cleanupPreview.counts.observation} 项，失败 Agent 数据{' '}
              {cleanupPreview.counts.agent_run} 项，孤立文件 {cleanupPreview.counts.orphan_file}{' '}
              项；预计释放 {(cleanupPreview.bytes / 1024 / 1024).toFixed(1)} MiB。
            </p>
          )}
        </Group>
        <Group title="平台职位保留">
          <PreferenceToggle
            className={styles.preferenceToggle}
            title="自动清理"
            checked={enabled}
            disabledReason={form.inert ? '正在保存设置' : busy ? '正在执行维护任务' : undefined}
            onChange={(checked) => {
              setEnabled(checked);
              setDays(
                retention.enabled ? String(retention.policy.retentionDays) : defaultRetentionDays,
              );
              setPreview(null);
            }}
          />
          <form
            ref={form.ref}
            inert={busy || form.inert}
            onSubmit={form.onSubmit}
            className={workflowStyles.schedule}
            hidden={!enabled}
          >
            {enabled && (
              <>
                <label>
                  保留天数
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    step={1}
                    required
                    value={days}
                    onChange={(event) => {
                      setDays(event.target.value);
                      setPreview(null);
                    }}
                  />
                </label>
                <div className="inline-actions">
                  <button
                    className="button-secondary"
                    type="button"
                    onClick={() => {
                      if (form.ref.current?.reportValidity()) submit('preview');
                    }}
                  >
                    {pending === 'preview' ? maintenanceProgress.preview : '预览清理范围'}
                  </button>
                </div>
              </>
            )}
          </form>
          {preview && (
            <div role="status" className={styles.retentionPreview}>
              <p>
                可清理 {preview.eligible} 个职位，受保护 {preview.protected}{' '}
                个。启用后将定期永久删除符合条件的职位。
              </p>
            </div>
          )}
        </Group>
        <Group title="数据与备份" disabled={busy || form.inert}>
          <dl className={styles.storagePaths}>
            <dt>数据目录</dt>
            <dd>{initial.dataRoot}</dd>
            <dt>备份目录</dt>
            <dd>{initial.directory}</dd>
            <dt>最近备份</dt>
            <dd>
              {latest
                ? new Date(latest).toLocaleString('zh-CN', {
                    timeZone: 'Asia/Shanghai',
                    hour12: false,
                  })
                : '暂无'}
            </dd>
          </dl>
          <div className="inline-actions">
            <button
              className="button-primary"
              type="button"
              onClick={() => {
                submit('create');
              }}
            >
              {pending === 'create' ? maintenanceProgress.create : '立即备份'}
            </button>
            <button
              className="button-secondary"
              type="button"
              disabled={!latest}
              onClick={() => {
                submit('verify');
              }}
            >
              {pending === 'verify' ? maintenanceProgress.verify : '校验最近备份'}
            </button>
          </div>
          <details
            onToggle={(event) => {
              if (!event.currentTarget.open) setRestoreBackup(null);
            }}
          >
            <summary>备份列表（{backups.length}）</summary>
            {backups.length ? (
              <ul className={styles.backupList}>
                {backups.map((backup) => (
                  <li key={backup.directory}>
                    <span>
                      {backup.createdAt
                        ? new Date(backup.createdAt).toLocaleString('zh-CN', {
                            timeZone: 'Asia/Shanghai',
                            hour12: false,
                          })
                        : '备份信息无效'}
                    </span>
                    <button
                      type="button"
                      className="button-secondary"
                      disabled={!backup.manifestValid}
                      onClick={(event) => {
                        restoreTrigger.current = event.currentTarget;
                        setRestoreBackup(backup);
                      }}
                    >
                      恢复
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p>暂无备份</p>
            )}
            {restoreBackup && (
              <div
                ref={restoreGuide}
                className={styles.retentionPreview}
                role="status"
                tabIndex={-1}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') closeRestoreGuide();
                }}
              >
                <p>关闭 Web、Worker 和其他 CLI 后，运行以下预检命令，再按输出令牌追加确认参数。</p>
                <code>
                  node apps/cli/dist/main.js backup restore{' '}
                  {JSON.stringify(restoreBackup.directory)}
                </code>
                <div className="inline-actions">
                  <button type="button" className="button-secondary" onClick={closeRestoreGuide}>
                    收起
                  </button>
                </div>
              </div>
            )}
          </details>
        </Group>
      </div>
    </section>
  );
}

/** 两个独立面板分别管理启动配置与维护任务的状态。 */
export function RuntimeSettings({ initial }: { initial: SettingsOverview }): ReactElement {
  return (
    <>
      <RuntimePreferences initial={initial.runtime} />
      <Maintenance initial={initial} />
    </>
  );
}
