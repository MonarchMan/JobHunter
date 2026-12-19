'use client';

import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import type {
  EditableSettings,
  RuntimeSettingChange,
} from '@jobhunter/common/config/editable-settings';
import type { PlatformRetentionResult } from '@jobhunter/recruitment/platform-application/platform-retention';
import type { SettingsOverview } from '../../src/server/settings-runtime.js';
import { mutationHeaders } from '../../src/client/csrf.js';
import { SelectField } from '../components/forms/select-field.js';
import { useToast } from '../components/toast-provider.js';
import { useSettingsForm } from './settings-save.js';
import styles from './settings-details.module.css';
import layout from './settings.module.css';

const endpoint = '/api/settings/runtime';
const browsers = [
  { value: 'auto', label: '自动选择' },
  { value: 'chrome', label: 'Chrome' },
  { value: 'edge', label: 'Edge' },
];

/** 设置写操作共用同源令牌和服务端错误摘要。 */
async function changeSettings<T>(method: 'PATCH' | 'POST', payload: unknown): Promise<T> {
  const response = await fetch(endpoint, {
    method,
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
  return (
    <fieldset id={id} className={styles.runtimeGroup} disabled={disabled}>
      <legend>{title}</legend>
      {children}
    </fieldset>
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

/** 运行设置统一保存，浏览器检测与已保存模型测试仍单独执行。 */
function RuntimePreferences({ initial }: { initial: EditableSettings }): ReactElement {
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
      <div className={styles.groupList}>
        <Group title="平台采集">
          <form {...collection.form}>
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
              默认额外等待（秒）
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
            <p className={styles.fieldHelp}>
              填 0 表示不额外等待。已单独配置间隔的平台使用专属值。
            </p>
          </form>
        </Group>
        <Group title="浏览器连接">
          <form {...connection.form}>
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
          <form {...model.form} className={styles.modelFields}>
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
                    await changeSettings('POST', { action: 'model' });
                    return '已保存的模型连接成功。';
                  })
                }
              >
                测试已保存模型
              </button>
            </div>
          </form>
        </Group>
        <Group title="后台任务并发">
          <form {...worker.form}>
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

/** 预览与启用使用同一令牌；只有执行器已提交的结果才更新保留策略或备份时间。 */
function Maintenance({ initial }: { initial: SettingsOverview }): ReactElement {
  const [retention, setRetention] = useState(initial.retention);
  const [days, setDays] = useState(String(initial.retention.policy.retentionDays));
  const [latest, setLatest] = useState(initial.latest);
  const [preview, setPreview] = useState<PlatformRetentionResult | null>(null);
  const [task, setTask] = useState<{ id: string; action: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const busy = submitting || task !== null;
  const submit = async (
    action: 'create' | 'verify' | 'enable' | 'preview' | 'disable',
  ): Promise<void> => {
    setSubmitting(true);
    setMessage('');
    try {
      const command =
        action === 'preview'
          ? { days: Number(days) }
          : action === 'enable'
            ? { token: preview?.confirmationToken }
            : {};
      const { taskId } = await changeSettings<{ taskId: string }>('POST', {
        action,
        ...command,
        requestId: crypto.randomUUID(),
      });
      setTask({ id: taskId, action });
      setMessage('已提交，正在等待后台任务完成。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '提交失败。');
    } finally {
      setSubmitting(false);
    }
  };
  useEffect(() => {
    if (!task) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async (): Promise<void> => {
      try {
        const response = await fetch(endpoint + '?task=' + task.id, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('无法读取任务状态，请到任务页查看结果。');
        const { data } = (await response.json()) as {
          data: { status: string; result: PlatformRetentionResult | { createdAt: string } | null };
        };
        if (controller.signal.aborted) return;
        if (data.status === 'pending' || data.status === 'running') {
          timer = setTimeout(() => void poll(), 1000);
          return;
        }
        if (data.status !== 'succeeded' || !data.result)
          throw new Error(
            task.action === 'enable'
              ? '启用失败，请重新预览再确认。'
              : '任务未完成，请到任务页查看原因。',
          );
        if ('createdAt' in data.result) {
          setLatest(data.result.createdAt);
          setMessage(task.action === 'create' ? '备份已完成。' : '最近备份校验通过。');
        } else if (task.action === 'preview') {
          setPreview(data.result);
          setMessage('');
        } else {
          setRetention({ enabled: data.result.enabled, policy: data.result.policy });
          setPreview(null);
          setMessage(data.result.enabled ? '自动清理已启用。' : '自动清理已停用。');
        }
        setTask(null);
      } catch (error) {
        if (controller.signal.aborted) return;
        setMessage(error instanceof Error ? error.message : '读取任务失败。');
        setPreview(null);
        setTask(null);
      }
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [task]);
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
      </div>
      <div className={styles.groupList}>
        <Group title="平台职位保留" disabled={busy}>
          <p className={styles.fieldHelp}>
            {retention.enabled
              ? '自动清理已启用，当前保留 ' + String(retention.policy.retentionDays) + ' 天。'
              : '自动清理已关闭'}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit('preview');
            }}
          >
            <label>
              保留天数
              <input
                type="number"
                min={1}
                max={3650}
                required
                value={days}
                onChange={(e) => {
                  setDays(e.target.value);
                  setPreview(null);
                }}
              />
            </label>
            <div className="inline-actions">
              <button className="button-secondary" type="submit">
                预览清理范围
              </button>
              {retention.enabled && (
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => void submit('disable')}
                >
                  停用自动清理
                </button>
              )}
            </div>
          </form>
          {preview && (
            <div role="status" className={styles.retentionPreview}>
              <p>
                可清理 {preview.eligible} 个职位，受保护 {preview.protected}{' '}
                个。启用后将定期永久删除符合条件的职位。
              </p>
              <button className="button-danger" type="button" onClick={() => void submit('enable')}>
                确认启用自动清理
              </button>
            </div>
          )}
        </Group>
        <Group title="数据与备份" disabled={busy}>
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
            <button className="button-primary" type="button" onClick={() => void submit('create')}>
              立即备份
            </button>
            <button
              className="button-secondary"
              type="button"
              disabled={!latest}
              onClick={() => void submit('verify')}
            >
              校验最近备份
            </button>
          </div>
        </Group>
      </div>
      <p role="status" className={styles.feedback}>
        {message}
      </p>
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
