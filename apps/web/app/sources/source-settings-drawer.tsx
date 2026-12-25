'use client';

import type { WebSourceChannel, WebSourceSettings } from '@jobhunter/recruitment/contracts/web';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { mutationHeaders } from '../../src/client/csrf.js';
import { NumberField } from '../components/forms/number-field.js';
import { SelectField } from '../components/forms/select-field.js';
import { SwitchField } from '../components/forms/switch-field.js';
import { useToast } from '../components/toast-provider.js';
import { Icon } from '../components/ui-icon.js';
import { ChannelScheduleFields } from './channel-schedule-fields.js';
import { SourceHealthAction } from './source-actions.js';
import { channelLabels, healthLabels, sourceName } from './source-name.js';
import {
  settingsDraft,
  settingsChanges,
  samePlan,
  type ChannelDraft,
  type CollectionDraft,
} from './source-settings-model.js';
import styles from './source-settings-drawer.module.css';

/** 公司内的草稿分为逻辑渠道计划和物理来源采集参数，两种选择器只切换各自的编辑范围。 */
export function SourceSettingsDrawer({
  channels,
  settings,
  initialSourceId,
  initialChannel,
  activeSyncChannel,
  syncReady,
  onClose,
}: Readonly<{
  channels: readonly WebSourceChannel[];
  settings: WebSourceSettings;
  initialSourceId: string | undefined;
  initialChannel: WebSourceChannel['channel'];
  activeSyncChannel: WebSourceChannel['channel'];
  syncReady: boolean;
  onClose: () => void;
}>): ReactElement | null {
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLFieldSetElement>(null);
  const { showToast } = useToast();
  const client = useQueryClient();
  const [initial] = useState(() => settingsDraft(channels, settings));
  const [draft, setDraft] = useState(initial);
  const [editingField, setEditingField] = useState<keyof CollectionDraft | null>(null);
  const [selected, setSelected] = useState(initialChannel);
  const [sourceIds, setSourceIds] = useState<Record<string, string | undefined>>({
    [initialChannel]: initialSourceId,
  });
  const [busy, setBusy] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const channel = channels.find((entry) => entry.channel === selected) ?? channels[0];
  if (!channel) return null;
  const { id, companyId, companyName } = channel;
  const channelDraft = draft.plans[id];
  if (!channelDraft) return null;
  const plan = channelDraft.schedule ?? settings.defaultSchedule;
  const active = activeSyncChannel === channel.channel;
  const blocked = channel.supportStatus === 'blocked';
  const channelReason = blocked
    ? '此渠道暂无可同步的来源'
    : active
      ? undefined
      : `请在工作流偏好中切换至${channelLabels[channel.channel]}`;
  const scheduleDisabled = !active || !syncReady;
  const source =
    channel.sources.find((entry) => entry.id === sourceIds[channel.channel]) ?? channel.sources[0];
  const data = source ? draft.collection[source.id] : undefined;
  const options = source ? settings.pageSizes[source.id] : undefined;
  const minimumSeconds = (source?.minimumRequestIntervalMs ?? 0) / 1000;
  const { dirty, changes, errors } = settingsChanges(companyId, settings, initial, draft);
  const issue = (field: keyof CollectionDraft): string | undefined =>
    errors.find((item) => item.id === source?.id && item.field === field)?.message;
  // 仅在编辑途中允许留空。展示时计入站点下限，草稿仍只记录用户单独设置的值。
  const effectiveSeconds = Math.max(
    minimumSeconds,
    data?.seconds ? Number(data.seconds) : settings.defaultIntervalMs / 1000,
  );

  /** 恢复与初始计划相同的时间时仍沿用原继承关系。 */
  function updateChannel(patch: Partial<ChannelDraft>): void {
    setError('');
    setDraft((current) => {
      const previous = current.plans[id];
      if (!previous) return current;
      return { ...current, plans: { ...current.plans, [id]: { ...previous, ...patch } } };
    });
  }
  function updatePlan(value: WebSourceSettings['defaultSchedule']): void {
    const previous = initial.plans[id]?.schedule;
    const inherited = !previous && samePlan(value, settings.defaultSchedule);
    updateChannel({ schedule: inherited ? null : value });
  }
  function updateCollection(patch: Partial<CollectionDraft>): void {
    if (!source || !data) return;
    setError('');
    setDraft((current) => ({
      ...current,
      collection: { ...current.collection, [source.id]: { ...data, ...patch } },
    }));
  }
  function close(): void {
    dialog.current?.close();
    onClose();
  }
  function cancel(): void {
    if (busy) return;
    if (dirty) setDiscard(true);
    else close();
  }

  /** 1、定位其他标签页的错误。2、提交整个公司变更。3、更新列表并恢复触发按钮焦点。 */
  async function save(): Promise<void> {
    if (busy || !dirty) return;
    const first = errors[0];
    if (first) {
      const target = channels.find((entry) => entry.sources.some((item) => item.id === first.id));
      if (target) {
        setSelected(target.channel);
        setSourceIds({ ...sourceIds, [target.channel]: first.id });
        requestAnimationFrame(() =>
          content.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus(),
        );
      }
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/sources/settings', {
        method: 'PATCH',
        headers: await mutationHeaders(),
        body: JSON.stringify(changes),
      });
      const result = (await response.json()) as {
        data?: { saved: boolean };
        error?: { message?: string };
      };
      if (!response.ok || !result.data?.saved) {
        setError(result.error?.message ?? '渠道设置保存失败，请重试。');
        return;
      }
      void client.invalidateQueries({ queryKey: ['sources'] });
      showToast('渠道设置已保存。');
      close();
    } catch {
      setError('无法保存渠道设置，请检查连接后重试。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="channel-settings-title"
      className={styles.drawer}
      onCancel={(event) => {
        event.preventDefault();
        if (discard) setDiscard(false);
        else cancel();
      }}
      onClick={(event) => {
        if (
          event.target === event.currentTarget &&
          event.clientX < event.currentTarget.getBoundingClientRect().left
        )
          cancel();
      }}
    >
      <header className={styles.header}>
        <h2 id="channel-settings-title">{companyName} · 渠道设置</h2>
        <button
          type="button"
          aria-label="关闭渠道设置"
          className="button-close"
          onClick={cancel}
          disabled={busy}
        >
          <Icon name="close" />
        </button>
      </header>
      <fieldset ref={content} className={styles.body} disabled={busy || discard}>
        <div className={styles.channels} role="group" aria-label="招聘渠道">
          {channels.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-pressed={entry.id === id}
              onClick={() => {
                setSelected(entry.channel);
              }}
            >
              {channelLabels[entry.channel]}
            </button>
          ))}
        </div>
        <section className={styles.group}>
          <label className={styles.row}>
            启用渠道
            <SwitchField
              label="启用渠道"
              checked={channelDraft.enabled}
              disabledReason={channelReason}
              onChange={(enabled) => {
                updateChannel({ enabled });
              }}
            />
          </label>
        </section>
        {!blocked && (
          <section className={styles.group} aria-label="同步计划">
            <div className={styles.row}>
              <h3>同步计划</h3>
              <button
                type="button"
                className={styles.reset}
                aria-label="恢复全局同步计划"
                disabled={!channelDraft.schedule}
                onClick={() => {
                  updateChannel({ schedule: null });
                }}
              >
                恢复默认
              </button>
            </div>
            <label className={styles.row}>
              定时同步
              <SwitchField
                label="定时同步"
                checked={plan.enabled}
                disabled={scheduleDisabled}
                onChange={(enabled) => {
                  updatePlan({ ...plan, enabled });
                }}
              />
            </label>
            {plan.enabled && (
              <fieldset className={styles.plan} disabled={scheduleDisabled} key={id}>
                <ChannelScheduleFields plan={plan} onChange={updatePlan} />
              </fieldset>
            )}
          </section>
        )}
        {source && data && (
          <section className={styles.group} aria-label="采集设置">
            <div className={styles.row}>
              <h3>采集设置</h3>
              <button
                type="button"
                className={styles.reset}
                aria-label="恢复默认采集设置"
                disabled={(!data.seconds && !data.pageSize) || source.supportStatus === 'blocked'}
                onClick={() => {
                  updateCollection({ seconds: '', pageSize: '' });
                }}
              >
                恢复默认
              </button>
            </div>
            {channel.sources.length > 1 && (
              <div className={styles.row}>
                来源
                <SelectField
                  name="physical-source"
                  label="物理来源"
                  compact
                  value={source.id}
                  onValueChange={(value) => {
                    setSourceIds({ ...sourceIds, [channel.channel]: value });
                  }}
                  options={channel.sources.map((item) => ({
                    value: item.id,
                    label: sourceName(item, channel.channel),
                  }))}
                />
              </div>
            )}
            {source.supportStatus === 'blocked' ? (
              <p className={styles.note}>此来源暂不支持采集。</p>
            ) : (
              <>
                <div className={styles.row}>
                  请求间隔
                  <div className={styles.number}>
                    <NumberField
                      label="请求间隔"
                      min={0}
                      max={60}
                      step="any"
                      value={
                        editingField === 'seconds' || issue('seconds')
                          ? data.seconds
                          : effectiveSeconds
                      }
                      aria-invalid={!!issue('seconds')}
                      onChange={(event) => {
                        setEditingField('seconds');
                        updateCollection({ seconds: event.currentTarget.value });
                      }}
                      onBlur={() => {
                        setEditingField(null);
                      }}
                    />
                    秒
                  </div>
                </div>
                {issue('seconds') ? (
                  <p role="alert">{issue('seconds')}</p>
                ) : editingField === 'seconds' &&
                  data.seconds &&
                  Number(data.seconds) < minimumSeconds ? (
                  <p className={styles.note}>该来源的请求间隔至少为 {minimumSeconds} 秒。</p>
                ) : null}
                {options && (
                  <div className={styles.row}>
                    每页职位数
                    <div className={styles.number}>
                      <NumberField
                        label="每页职位数"
                        min={1}
                        max={options.max}
                        step={1}
                        value={
                          editingField === 'pageSize'
                            ? data.pageSize
                            : data.pageSize || options.defaultValue
                        }
                        aria-invalid={!!issue('pageSize')}
                        onChange={(event) => {
                          setEditingField('pageSize');
                          updateCollection({ pageSize: event.currentTarget.value });
                        }}
                        onBlur={() => {
                          setEditingField(null);
                        }}
                      />
                      条
                    </div>
                  </div>
                )}
                {issue('pageSize') && <p role="alert">{issue('pageSize')}</p>}
                <div className={[styles.row, styles.health].join(' ')}>
                  <span data-health={source.healthStatus}>{healthLabels[source.healthStatus]}</span>
                  <SourceHealthAction
                    key={source.id}
                    source={source}
                    contextLabel={sourceName(source, channel.channel)}
                  />
                </div>
              </>
            )}
          </section>
        )}
      </fieldset>
      <footer className={styles.footer}>
        {discard ? (
          <>
            <p role="alert">放弃未保存的修改？</p>
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                setDiscard(false);
              }}
            >
              继续编辑
            </button>
            <button type="button" className={styles.discard} onClick={close}>
              放弃修改
            </button>
          </>
        ) : (
          <>
            {error && <p role="alert">{error}</p>}
            <button type="button" className="button-secondary" onClick={cancel} disabled={busy}>
              取消
            </button>
            <button
              type="button"
              className="button-primary"
              onClick={() => void save()}
              disabled={!dirty || busy}
            >
              {busy ? '保存中…' : '保存'}
            </button>
          </>
        )}
      </footer>
    </dialog>
  );
}
