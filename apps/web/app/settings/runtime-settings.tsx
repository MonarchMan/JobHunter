'use client';

import { useEffect, useState, type SyntheticEvent, type ReactElement, type ReactNode } from 'react';
import type {
  EditableSettings,
  RuntimeSettingChange,
} from '@jobhunter/common/config/editable-settings';
import type { PlatformRetentionResult } from '@jobhunter/recruitment/platform-application/platform-retention';
import type { SettingsOverview } from '../../src/server/settings-runtime.js';
import { mutationHeaders } from '../../src/client/csrf.js';
import { SelectField } from '../components/forms/select-field.js';
import { useToast } from '../components/toast-provider.js';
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

/** 用可访问的字段集区分每项独立提交的运行配置。 */
function Group({
  id,
  title,
  disabled,
  children,
}: {
  id?: string;
  title: string;
  disabled: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <fieldset id={id} className={styles.runtimeGroup} disabled={disabled}>
      <legend>{title}</legend>
      {children}
    </fieldset>
  );
}

/** 每组独立提交；服务地址或密钥有误时保留草稿供修正。 */
function RuntimePreferences({ initial }: { initial: EditableSettings }): ReactElement {
  const [saved, setSaved] = useState(initial);
  const [browser, setBrowser] = useState(initial.browser);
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
  const save = (
    event: SyntheticEvent<HTMLFormElement>,
    group: RuntimeSettingChange['group'],
  ): void => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const field = (key: string): string => {
      const value = data.get(key);
      return typeof value === 'string' ? value : '';
    };
    let change: RuntimeSettingChange;
    switch (group) {
      case 'collection':
        change = {
          group,
          batches: Number(field('batches')),
          intervalMs: Math.round(Number(field('seconds')) * 1000),
        };
        break;
      case 'browser':
        change = { group, browser };
        break;
      case 'model':
        change = {
          group,
          baseUrl: field('baseUrl'),
          model: field('model'),
          apiKey: field('apiKey'),
        };
        break;
      case 'worker':
        change = { group, concurrency: Number(field('concurrency')) };
        break;
    }
    void run(async () => {
      setSaved(await changeSettings<EditableSettings>('PATCH', change));
      if (group === 'model') (form.elements.namedItem('apiKey') as HTMLInputElement).value = '';
      return '已保存，重新启动 JobHunter 后应用到任务。';
    });
  };
  const saveButton = (
    <button className="button-secondary" type="submit">
      保存
    </button>
  );
  return (
    <section id="settings-runtime" className={layout.settingsPanel} aria-labelledby="runtime-title">
      <div className={layout.sectionHeading}>
        <h2 id="runtime-title" className={layout.panelTitle}>
          运行设置
        </h2>
      </div>
      <div className={styles.groupList}>
        <Group title="平台采集" disabled={busy}>
          <form
            onSubmit={(e) => {
              save(e, 'collection');
            }}
          >
            <label>
              每次采集批数
              <input
                name="batches"
                type="number"
                required
                min={1}
                max={20}
                defaultValue={saved.batches}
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
                defaultValue={saved.intervalMs / 1000}
              />
            </label>
            {saveButton}
            <p className={styles.fieldHelp}>
              填 0 表示不额外等待。已单独配置间隔的平台使用专属值。
            </p>
          </form>
        </Group>
        <Group title="浏览器连接" disabled={busy}>
          <form
            onSubmit={(e) => {
              save(e, 'browser');
            }}
          >
            <label>
              平台连接浏览器
              <SelectField
                name="browser"
                label="平台连接浏览器"
                value={browser}
                options={browsers}
                compact
                disabled={busy}
                onValueChange={(v) => {
                  setBrowser(v as EditableSettings['browser']);
                }}
              />
            </label>
            <div className="inline-actions">
              {saveButton}
              <button
                type="button"
                className="button-secondary"
                onClick={() =>
                  void run(async () => {
                    const result = await changeSettings<{ detected: boolean }>('POST', {
                      action: 'browser',
                      browser,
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
        <Group id="settings-model" title="AI 模型" disabled={busy}>
          <form
            className={styles.modelFields}
            onSubmit={(e) => {
              save(e, 'model');
            }}
          >
            <label>
              服务地址
              <input name="baseUrl" type="url" defaultValue={saved.baseUrl} required />
            </label>
            <label>
              模型名称
              <input name="model" defaultValue={saved.model} />
            </label>
            <label>
              API 密钥
              <input
                name="apiKey"
                type="password"
                autoComplete="new-password"
                placeholder={saved.hasKey ? '已设置，留空保留' : '输入密钥'}
              />
            </label>
            <div className="inline-actions">
              {saveButton}
              <button
                type="button"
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
        <Group title="后台任务并发" disabled={busy}>
          <form
            onSubmit={(e) => {
              save(e, 'worker');
            }}
          >
            <label>
              同时运行的网络任务上限
              <input
                name="concurrency"
                type="number"
                required
                min={1}
                max={32}
                defaultValue={saved.concurrency}
              />
            </label>
            {saveButton}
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
