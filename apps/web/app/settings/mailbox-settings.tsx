'use client';

import type {
  MailboxSettingsSnapshot,
  MailboxSettingsView,
} from '@jobhunter/recruitment/mail-application';
import type { ReactElement } from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { mutationHeaders } from '../../src/client/csrf.js';
import { ConfirmDialog } from '../components/confirm-dialog.js';
import { Icon } from '../components/ui-icon.js';
import { NumberField } from '../components/forms/number-field.js';
import { SelectField } from '../components/forms/select-field.js';
import { TimePicker } from '../components/forms/time-picker.js';
import type { EditableSettings } from '@jobhunter/common/config/editable-settings';
import { useToast } from '../components/toast-provider.js';
import { useSettingsForm } from './settings-save.js';
import styles from './settings-details.module.css';
import layout from './settings.module.css';
import { PreferenceToggle } from './preference-toggle.js';
import { MailboxFolderField } from './mailbox-folder-field.js';
import { GmailSetupDialog } from './gmail-setup-dialog.js';
import {
  SyncFrequencyField,
  syncFrequencyLabel,
  type SyncFrequency,
} from './sync-frequency-field.js';

interface MailboxSettingsProperties {
  readonly initial: MailboxSettingsSnapshot;
  readonly gmailSetup: string | null;
  readonly mailModelMode: EditableSettings['mailModelMode'];
  readonly modelAvailable: boolean;
}

type AddMailboxProvider = 'gmail' | 'microsoft-graph' | 'imap';
const oauthChannelKey = 'jobhunter.mail.oauth.channel';

/** 启停请求只锁定当前行，提交中的标记不写入邮箱配置。 */
type MailboxRow = MailboxSettingsView & { readonly toggling?: boolean };

/** 在连接列表和类型菜单复用本地服务商标识。 */
function MailProviderMark({ provider }: { provider: AddMailboxProvider }): ReactElement {
  return provider === 'imap' ? (
    <span className={styles.mailboxProviderMark} aria-hidden="true">
      IMAP
    </span>
  ) : (
    <img
      className={styles.mailboxProviderIcon}
      src={
        provider === 'gmail'
          ? '/assets/mail-providers/gmail.svg'
          : '/assets/mail-providers/microsoft.svg'
      }
      alt=""
    />
  );
}

interface ApiResponse<T> {
  readonly data?: T;
  readonly error?: { readonly message?: string };
}

/** 设置页的邮箱连接管理；授权码只在用户主动显示期间短暂保留于客户端状态。 */
export function MailboxSettings({
  initial,
  gmailSetup,
  mailModelMode,
  modelAvailable,
}: MailboxSettingsProperties): ReactElement {
  const [mailboxes, setMailboxes] = useState<readonly MailboxRow[]>(initial.mailboxes);
  const [showProviderPicker, setShowProviderPicker] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const providerMenu = useRef<HTMLDivElement>(null);
  const editTrigger = useRef<HTMLButtonElement>(null);
  const [deletion, setDeletion] = useState<{
    mailbox: MailboxSettingsView;
    trigger: HTMLButtonElement;
  } | null>(null);
  const focusAfterDeletion = useRef(false);
  const [showImapForm, setShowImapForm] = useState(false);
  const [oauthBusy, setOAuthBusy] = useState(false);
  const [showGmailSetup, setShowGmailSetup] = useState(false);
  const [gmailImported, setGmailImported] = useState(false);
  const oauthWindow = useRef<{ popup: Window; channel: BroadcastChannel } | null>(null);
  const [preset, setPreset] = useState<'qq' | 'custom'>('qq');
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [host, setHost] = useState('');
  const [port, setPort] = useState('993');
  const [lookback, setLookback] = useState('30');
  const [connectedKey, setConnectedKey] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editFolders, setEditFolders] = useState<readonly string[]>([]);
  const [editLookback, setEditLookback] = useState('30');
  const [editFrequency, setEditFrequency] = useState<SyncFrequency>({
    frequency: 'daily',
    weekday: 1,
  });
  const [editTime, setEditTime] = useState('03:00');
  const [modelMode, setModelMode] = useState(mailModelMode);
  const [savedModelMode, setSavedModelMode] = useState(mailModelMode);
  const [editPassword, setEditPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const credentialRead = useRef<AbortController | null>(null);
  const [savedPassword, setSavedPassword] = useState<{
    mailboxKey: string;
    password: string;
  } | null>(null);
  const [savedPasswordBusy, setSavedPasswordBusy] = useState(false);
  const { showToast } = useToast();

  // 菜单可能位于窄屏下沿，打开后让全部选项可见并接续键盘操作。
  useLayoutEffect(() => {
    const menu = providerMenu.current;
    if (!showProviderPicker || !menu) return;
    menu.querySelector('button')?.focus({ preventScroll: true });
    menu.scrollIntoView({ block: 'nearest' });
  }, [showProviderPicker]);

  /** 隐藏时同时撤销读取意图，避免切换编辑状态后迟到的响应重新显示明文。 */
  const hideSavedPassword = useCallback((): void => {
    credentialRead.current?.abort();
    credentialRead.current = null;
    setSavedPassword(null);
    setSavedPasswordBusy(false);
  }, []);

  useEffect(
    () => () => {
      credentialRead.current?.abort();
      oauthWindow.current?.channel.close();
    },
    [],
  );

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const connected = query.get('mailboxConnected');
    const error = query.get('mailboxError');
    if (!connected && !error) return;
    // 授权窗口回到同源后只回传结果，授权码和令牌始终由服务端处理。
    const channelName = sessionStorage.getItem(oauthChannelKey);
    if (channelName) {
      sessionStorage.removeItem(oauthChannelKey);
      const channel = new BroadcastChannel(channelName);
      channel.postMessage(error ?? connected);
      channel.close();
      window.close();
      return;
    }
    // 单独打开回调页时仍在当前页显示结果。
    if (connected) {
      const added = initial.mailboxes.findLast((item) => item.providerKey === connected);
      if (added) setConnectedKey(added.mailboxKey);
    }
    if (connected === 'gmail') showToast('Gmail 已连接，OAuth 凭据已加密保存。');
    if (connected === 'microsoft-graph') showToast('Microsoft 邮箱已连接，OAuth 凭据已加密保存。');
    if (error) showToast(oauthErrorMessage(error), 'error');
    query.delete('mailboxConnected');
    query.delete('mailboxError');
    const search = query.toString();
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${search ? `?${search}` : ''}#settings-mailbox`,
    );
    document.getElementById('settings-mailbox')?.scrollIntoView();
  }, [initial.mailboxes, showToast]);

  /** 只刷新邮箱列表，保留原页其他表单的未保存内容。 */
  const refreshMailboxes = async (provider: AddMailboxProvider): Promise<void> => {
    try {
      const response = await fetch('/api/mailboxes', { cache: 'no-store' });
      const body = (await response.json()) as ApiResponse<MailboxSettingsSnapshot>;
      if (!response.ok || !body.data) throw new Error();
      setMailboxes(body.data.mailboxes);
      const added = body.data.mailboxes.findLast(
        (item) =>
          item.providerKey === provider &&
          !mailboxes.some((known) => known.mailboxKey === item.mailboxKey),
      );
      if (added) setConnectedKey(added.mailboxKey);
      showToast('邮箱已连接。');
    } catch {
      showToast('邮箱已连接，列表刷新失败，请刷新页面。', 'warning');
    }
  };

  /** 发起只读 OAuth 授权；令牌交换只在服务端回调中进行。 */
  const startOAuth = async (provider: 'gmail' | 'microsoft-graph', file?: File): Promise<void> => {
    setShowProviderPicker(false);
    // 1、在用户点击时同步打开窗口。已有授权未结束时复用它，避免覆盖一次性 Cookie。
    const current = oauthWindow.current;
    if (current && !current.popup.closed) {
      current.popup.focus();
      return;
    }
    current?.channel.close();
    oauthWindow.current = null;
    if (provider === 'gmail' && !gmailImported && gmailSetup && !file) {
      if (gmailSetup === 'unavailable')
        showToast('无法读取 Gmail 凭据，请检查本机凭据库。', 'error');
      else setShowGmailSetup(true);
      return;
    }
    const popup = window.open('', '_blank', 'popup,width=560,height=720');
    if (!popup) {
      const message = '授权窗口被拦截，请允许此站点打开弹窗后重试。';
      if (file) throw new Error(message);
      showToast(message, 'error');
      return;
    }
    popup.opener = null;
    setOAuthBusy(true);
    try {
      const response = await fetch(`/api/mailboxes/oauth/${provider}/start`, {
        method: 'POST',
        headers: await mutationHeaders(),
        ...(file ? { body: file } : {}),
      });
      const body = (await response.json()) as ApiResponse<{ readonly authorizationUrl: string }>;
      const authorizationUrl = body.data?.authorizationUrl;
      if (!response.ok || !authorizationUrl) {
        throw new Error(body.error?.message ?? 'OAuth 授权启动失败。');
      }
      if (popup.closed) return;
      // 2、通道名只保存在弹窗的同源会话中，跨站登录不依赖 opener 或轮询。
      const channel = new BroadcastChannel(crypto.randomUUID());
      oauthWindow.current = { popup, channel };
      popup.sessionStorage.setItem(oauthChannelKey, channel.name);
      channel.onmessage = ({ data }: MessageEvent<string>) => {
        channel.close();
        oauthWindow.current = null;
        if (data === provider) {
          if (provider === 'gmail') setGmailImported(true);
          void refreshMailboxes(provider);
        } else showToast(oauthErrorMessage(data), 'error');
      };
      popup.location.replace(authorizationUrl);
    } catch (error) {
      popup.close();
      oauthWindow.current?.channel.close();
      oauthWindow.current = null;
      if (file) throw error;
      showToast(error instanceof Error ? error.message : 'OAuth 授权启动失败。', 'error');
    } finally {
      setOAuthBusy(false);
    }
  };

  /** 取消或保存成功后清空凭据，重新打开时从同一组默认值开始。 */
  const resetMailbox = (): void => {
    setShowImapForm(false);
    setPreset('qq');
    setAddress('');
    setPassword('');
    setShowPassword(false);
    setHost('');
    setPort('993');
    setLookback('30');
  };

  const adding =
    showImapForm &&
    (preset !== 'qq' || address !== '' || password !== '' || port !== '993' || lookback !== '30');
  const addForm = useSettingsForm('添加邮箱', adding, async () => {
    const response = await fetch('/api/mailboxes', {
      method: 'POST',
      headers: await mutationHeaders(),
      body: JSON.stringify({
        preset,
        address,
        password,
        ...(preset === 'custom' ? { host } : {}),
        port: Number(port),
        tls: 'ssl',
        folders: ['INBOX'],
        initialLookbackDays: Number(lookback),
      }),
    });
    const body = (await response.json()) as ApiResponse<MailboxSettingsView>;
    const created = body.data;
    if (!response.ok || !created) throw new Error(body.error?.message ?? '邮箱添加失败。');
    setMailboxes((current) => [...current, created]);
    setConnectedKey(created.mailboxKey);
    resetMailbox();
  });

  /** 按稳定邮箱键替换当前行，保留其他邮箱已完成的修改。 */
  const replaceMailbox = (row: MailboxRow): void => {
    setMailboxes((current) =>
      current.map((item) => (item.mailboxKey === row.mailboxKey ? row : item)),
    );
  };

  /** 先切换按钮和状态，提交成功后使用服务端快照，失败时恢复原行。 */
  const toggleMailbox = async (mailbox: MailboxRow): Promise<void> => {
    if (mailbox.toggling) return;
    const enabled = !mailbox.enabled;
    replaceMailbox({ ...mailbox, enabled, toggling: true });
    try {
      const response = await fetch(`/api/mailboxes/${encodeURIComponent(mailbox.mailboxKey)}`, {
        method: 'PATCH',
        headers: await mutationHeaders(),
        body: JSON.stringify({ enabled }),
      });
      const body = (await response.json()) as ApiResponse<MailboxSettingsView>;
      const updated = body.data;
      if (!response.ok || !updated) throw new Error(body.error?.message ?? '邮箱设置保存失败。');
      replaceMailbox(updated);
      showToast(updated.enabled ? '邮箱同步已启用。' : '邮箱同步已暂停。');
    } catch (error) {
      replaceMailbox(mailbox);
      showToast(error instanceof Error ? error.message : '邮箱设置保存失败。', 'error');
    }
  };

  /** 确认时才请求断开指定邮箱，服务器确认成功前保留列表和编辑草稿。 */
  const deleteMailboxConnection = async (mailbox: MailboxSettingsView): Promise<void> => {
    const response = await fetch(`/api/mailboxes/${encodeURIComponent(mailbox.mailboxKey)}`, {
      method: 'DELETE',
      headers: await mutationHeaders(),
    });
    const body = (await response.json()) as ApiResponse<{ readonly disconnected: boolean }>;
    if (!response.ok || !body.data?.disconnected)
      throw new Error(body.error?.message ?? '邮箱连接删除失败。');
    hideSavedPassword();
    setMailboxes((current) => current.filter((item) => item.mailboxKey !== mailbox.mailboxKey));
    if (editingKey === mailbox.mailboxKey) {
      setEditingKey(null);
      setEditPassword('');
      setShowEditPassword(false);
    }
    focusAfterDeletion.current = true;
    showToast('邮箱连接已删除，既有申请记录和时间线已保留。');
  };

  // 成功后原行不再存在，等模态层卸载、背景可交互后再聚焦邮箱操作。
  useLayoutEffect(() => {
    if (deletion || !focusAfterDeletion.current) return;
    focusAfterDeletion.current = false;
    const add = menuTrigger.current;
    if (add?.disabled)
      addForm.ref.current?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
    else add?.focus();
  }, [deletion, addForm.ref]);

  /** 文件夹始终按标识数组编辑，展示名和分隔符不参与序列化。 */
  const beginEditing = useCallback(
    (mailbox: MailboxSettingsView): void => {
      hideSavedPassword();
      setEditingKey(mailbox.mailboxKey);
      setEditFolders(mailbox.folders);
      setEditLookback(String(mailbox.initialLookbackDays));
      setEditFrequency({ frequency: mailbox.syncFrequency, weekday: mailbox.syncWeekday });
      setEditTime(mailbox.syncTime);
      setEditPassword('');
      setShowEditPassword(false);
    },
    [hideSavedPassword],
  );

  /** 只在用户点击眼睛时读取授权码，并在再次隐藏或切换邮箱时清理明文。 */
  const toggleSavedPassword = async (mailbox: MailboxSettingsView): Promise<void> => {
    hideSavedPassword();
    if (savedPassword?.mailboxKey === mailbox.mailboxKey) return;
    const controller = new AbortController();
    credentialRead.current = controller;
    const { signal } = controller;
    setSavedPasswordBusy(true);
    try {
      const headers = await mutationHeaders(false);
      signal.throwIfAborted();
      const response = await fetch(
        `/api/mailboxes/${encodeURIComponent(mailbox.mailboxKey)}/credential`,
        { method: 'POST', cache: 'no-store', headers, signal },
      );
      const body = (await response.json()) as ApiResponse<{ readonly password: string }>;
      signal.throwIfAborted();
      if (!response.ok || !body.data?.password)
        throw new Error(body.error?.message ?? '授权码读取失败。');
      setSavedPassword({ mailboxKey: mailbox.mailboxKey, password: body.data.password });
    } catch (error) {
      if (!signal.aborted)
        showToast(error instanceof Error ? error.message : '授权码读取失败。', 'error');
    } finally {
      if (credentialRead.current === controller) {
        credentialRead.current = null;
        setSavedPasswordBusy(false);
      }
    }
  };

  const editing = mailboxes.find((item) => item.mailboxKey === editingKey);
  const editDirty =
    !!editing &&
    (editFolders.length !== editing.folders.length ||
      editFolders.some((id) => !editing.folders.includes(id)) ||
      editLookback !== String(editing.initialLookbackDays) ||
      editFrequency.frequency !== editing.syncFrequency ||
      (editFrequency.frequency === 'weekly' && editFrequency.weekday !== editing.syncWeekday) ||
      editTime !== editing.syncTime ||
      editPassword !== '');

  // 新连接自动展开以加载目录；已有编辑草稿时等其保存或取消，避免覆盖未提交的设置。
  useEffect(() => {
    if (!connectedKey || editDirty || addForm.inert) return;
    setConnectedKey(null);
    const connected = mailboxes.find((item) => item.mailboxKey === connectedKey);
    if (connected) {
      editTrigger.current = menuTrigger.current;
      beginEditing(connected);
    }
  }, [connectedKey, editDirty, addForm.inert, mailboxes, beginEditing]);

  const editForm = useSettingsForm('编辑邮箱', editDirty, async () => {
    if (!editing) return;
    const response = await fetch(`/api/mailboxes/${encodeURIComponent(editing.mailboxKey)}`, {
      method: 'PATCH',
      headers: await mutationHeaders(),
      body: JSON.stringify({
        folders: editFolders,
        initialLookbackDays: Number(editLookback),
        syncFrequency: editFrequency.frequency,
        syncWeekday: editFrequency.frequency === 'weekly' ? editFrequency.weekday : undefined,
        syncTime: editTime,
        ...(editing.providerKey === 'imap' && editPassword.length > 0
          ? { newPassword: editPassword }
          : {}),
      }),
    });
    const body = (await response.json()) as ApiResponse<MailboxSettingsView>;
    const updated = body.data;
    if (!response.ok || !updated) throw new Error(body.error?.message ?? '邮箱设置保存失败。');
    replaceMailbox(updated);
    hideSavedPassword();
    setEditPassword('');
    setEditingKey(null);
  });
  const aiForm = useSettingsForm(
    '邮件 AI 处理',
    modelMode !== savedModelMode,
    async () => {
      const response = await fetch('/api/settings/runtime', {
        method: 'PATCH',
        headers: await mutationHeaders(),
        body: JSON.stringify({ group: 'mail', modelMode }),
      });
      const body = (await response.json()) as ApiResponse<EditableSettings>;
      if (!response.ok || !body.data)
        throw new Error(body.error?.message ?? '邮件 AI 设置保存失败。');
      setSavedModelMode(body.data.mailModelMode);
      setModelMode(body.data.mailModelMode);
    },
    true,
  );

  // 新增表单位于所有连接之后，不能让焦点留在已卸载的菜单上。
  useLayoutEffect(() => {
    if (showImapForm) addForm.ref.current?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
  }, [showImapForm, addForm.ref]);
  useLayoutEffect(() => {
    if (editingKey) editForm.ref.current?.focus();
  }, [editingKey, editForm.ref]);

  return (
    <div className={styles.mailboxSettings} inert={addForm.inert}>
      <form {...aiForm}>
        <PreferenceToggle
          title="邮件分析"
          description="开启后，候选邮件正文将发送给模型进行分析。"
          checked={modelMode === 'configured'}
          onChange={(checked) => {
            if (checked && !modelAvailable) {
              showToast('请先保存有效的模型配置。', 'error');
              return;
            }
            setModelMode(checked ? 'configured' : 'off');
          }}
        />
      </form>
      <div className={layout.sectionHeading}>
        <h2 id="mailbox-title" className={layout.panelTitle}>
          邮箱连接
        </h2>
        <div
          className={styles.mailboxAddMenu}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setShowProviderPicker(false);
          }}
          onKeyDown={(event) => {
            if (showProviderPicker && (event.key === 'Escape' || event.key === 'Tab')) {
              if (event.key === 'Escape') event.preventDefault();
              setShowProviderPicker(false);
              menuTrigger.current?.focus();
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              if (!showProviderPicker) {
                setShowImapForm(false);
                setShowProviderPicker(true);
                return;
              }
              const items = Array.from(event.currentTarget.querySelectorAll('[role="menuitem"]'));
              const index = items.indexOf(event.target as Element);
              const offset = event.key === 'ArrowDown' ? 1 : -1;
              const next = items[(index + offset + items.length) % items.length];
              if (next instanceof HTMLElement) next.focus();
            }
          }}
        >
          <button
            ref={menuTrigger}
            type="button"
            className={styles.mailboxAddButton}
            aria-label="添加邮箱连接"
            disabled={adding || oauthBusy}
            aria-expanded={showProviderPicker}
            aria-haspopup="menu"
            onClick={() => {
              setShowProviderPicker((current) => !current);
              setShowImapForm(false);
            }}
          >
            <Icon name="plus" size={16} /> 添加邮箱
          </button>
          {showProviderPicker ? (
            <div
              ref={providerMenu}
              className={styles.mailboxProviderPicker}
              role="menu"
              aria-label="选择邮箱类型"
            >
              <button
                type="button"
                className={styles.mailboxProviderOption}
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  void startOAuth('gmail');
                }}
              >
                <MailProviderMark provider="gmail" />
                <span>
                  <strong>Gmail</strong>
                  <small>Google OAuth · 只读权限</small>
                </span>
              </button>
              <button
                type="button"
                className={styles.mailboxProviderOption}
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  void startOAuth('microsoft-graph');
                }}
              >
                <MailProviderMark provider="microsoft-graph" />
                <span>
                  <strong>Microsoft 365 / Outlook</strong>
                  <small>Microsoft OAuth · 只读权限</small>
                </span>
              </button>
              <button
                type="button"
                className={styles.mailboxProviderOption}
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  setShowImapForm(true);
                  setShowProviderPicker(false);
                }}
              >
                <MailProviderMark provider="imap" />
                <span>
                  <strong>IMAP 邮箱</strong>
                  <small>QQ、163 和企业邮箱等</small>
                </span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
      <div className={styles.mailboxList}>
        {mailboxes.length === 0 ? (
          <p className={styles.emptyMailbox}>尚未连接邮箱</p>
        ) : (
          mailboxes.map((mailbox) => (
            <article className={styles.mailboxCard} key={mailbox.mailboxKey}>
              <div className={styles.account}>
                <MailProviderMark provider={mailbox.providerKey} />
                <div className={styles.accountIdentity}>
                  <strong>{mailbox.displayAddress}</strong>
                  <small
                    className={styles.syncStatus}
                    data-status={mailbox.enabled ? mailbox.syncStatus : 'paused'}
                  >
                    {!mailbox.enabled
                      ? '已暂停同步'
                      : mailbox.syncStatus === 'not_synced'
                        ? '尚未同步'
                        : mailbox.syncStatus === 'auth_required'
                          ? '需要重新授权'
                          : mailbox.syncStatus === 'failed'
                            ? `最近同步失败：${mailbox.lastErrorCategory ?? '未知错误'}`
                            : '已准备同步'}
                  </small>
                </div>
              </div>
              <div className={styles.credentials}>
                <small>
                  {mailbox.providerKey === 'imap' ? '授权码：已保存' : 'OAuth 凭据：已保存'}
                </small>
                <small>
                  {syncFrequencyLabel(mailbox.syncFrequency, mailbox.syncWeekday)}{' '}
                  {mailbox.syncTime} 同步
                </small>
                {mailbox.providerKey === 'imap' ? (
                  <span className={styles.savedCredential}>
                    <input
                      aria-label={`已保存授权码 ${mailbox.displayAddress}`}
                      type={savedPassword?.mailboxKey === mailbox.mailboxKey ? 'text' : 'password'}
                      value={
                        savedPassword?.mailboxKey === mailbox.mailboxKey
                          ? savedPassword.password
                          : '••••••••'
                      }
                      readOnly
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      className={styles.secretToggle}
                      aria-label={
                        savedPassword?.mailboxKey === mailbox.mailboxKey
                          ? `隐藏已保存授权码 ${mailbox.displayAddress}`
                          : `显示已保存授权码 ${mailbox.displayAddress}`
                      }
                      aria-pressed={savedPassword?.mailboxKey === mailbox.mailboxKey}
                      disabled={savedPasswordBusy}
                      onClick={() => {
                        void toggleSavedPassword(mailbox);
                      }}
                    >
                      <Icon
                        name={savedPassword?.mailboxKey === mailbox.mailboxKey ? 'eyeOff' : 'eye'}
                        size={18}
                      />
                    </button>
                  </span>
                ) : null}
              </div>
              <div className={styles.mailboxActions}>
                <button
                  type="button"
                  className={[styles.mailboxAction, 'button-secondary'].join(' ')}
                  aria-label={`${mailbox.enabled ? '暂停' : '启用'}邮箱同步 ${mailbox.displayAddress}`}
                  title={mailbox.enabled ? '暂停邮箱同步' : '启用邮箱同步'}
                  aria-busy={mailbox.toggling}
                  disabled={mailbox.toggling}
                  onClick={() => {
                    void toggleMailbox(mailbox);
                  }}
                >
                  <Icon name={mailbox.enabled ? 'pause' : 'play'} size={18} />
                </button>
                <button
                  type="button"
                  className={[styles.mailboxAction, 'button-secondary'].join(' ')}
                  aria-label={`编辑邮箱连接 ${mailbox.displayAddress}`}
                  title="编辑邮箱连接"
                  disabled={editDirty || mailbox.toggling}
                  onClick={(event) => {
                    editTrigger.current = event.currentTarget;
                    beginEditing(mailbox);
                  }}
                >
                  <Icon name="edit" size={18} />
                </button>
                <button
                  type="button"
                  className={[styles.mailboxAction, styles.removeAction, 'button-secondary'].join(
                    ' ',
                  )}
                  aria-label={`删除邮箱连接 ${mailbox.displayAddress}`}
                  title="删除邮箱连接"
                  disabled={mailbox.toggling}
                  aria-haspopup="dialog"
                  onClick={(event) => {
                    setDeletion({ mailbox, trigger: event.currentTarget });
                  }}
                >
                  <Icon name="trash" size={18} />
                </button>
              </div>
              {editingKey === mailbox.mailboxKey ? (
                <form
                  {...editForm}
                  className={styles.mailboxEditForm}
                  aria-label={`编辑邮箱连接 ${mailbox.displayAddress}`}
                  tabIndex={-1}
                >
                  <MailboxFolderField
                    mailboxKey={mailbox.mailboxKey}
                    value={editFolders}
                    onChange={setEditFolders}
                  />
                  <label>
                    初次回溯天数
                    <NumberField
                      label="初次回溯天数"
                      required
                      min="1"
                      max="365"
                      value={editLookback}
                      onChange={(event) => {
                        setEditLookback(event.target.value);
                      }}
                    />
                  </label>
                  <label>
                    同步频率
                    <SyncFrequencyField
                      name="mailbox-sync-frequency"
                      value={editFrequency}
                      onChange={setEditFrequency}
                    />
                  </label>
                  <label>
                    同步时间
                    <TimePicker label="同步时间" value={editTime} onChange={setEditTime} />
                  </label>
                  {mailbox.providerKey === 'imap' ? (
                    <label className={styles.mailboxPassword}>
                      新授权码
                      <span className={styles.secretInput}>
                        <input
                          aria-label="新授权码（不修改请留空）"
                          placeholder="留空不改"
                          type={showEditPassword ? 'text' : 'password'}
                          value={editPassword}
                          autoComplete="new-password"
                          onChange={(event) => {
                            setEditPassword(event.target.value);
                          }}
                        />
                        <button
                          type="button"
                          className={styles.secretToggle}
                          aria-label={showEditPassword ? '隐藏新授权码' : '显示新授权码'}
                          aria-pressed={showEditPassword}
                          onClick={() => {
                            setShowEditPassword((current) => !current);
                          }}
                        >
                          <Icon name={showEditPassword ? 'eyeOff' : 'eye'} size={18} />
                        </button>
                      </span>
                    </label>
                  ) : null}
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => {
                      hideSavedPassword();
                      setEditingKey(null);
                      setEditPassword('');
                      setShowEditPassword(false);
                      // 草稿清空、触发按钮恢复启用后再还原焦点。
                      requestAnimationFrame(() => editTrigger.current?.focus());
                    }}
                  >
                    取消
                  </button>
                </form>
              ) : null}
            </article>
          ))
        )}
      </div>
      {showImapForm ? (
        <form {...addForm} className={styles.mailboxForm}>
          <div className={styles.mailboxFormHeader}>
            <h3>添加 IMAP 邮箱</h3>
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                resetMailbox();
                requestAnimationFrame(() => menuTrigger.current?.focus());
              }}
            >
              取消
            </button>
          </div>
          {preset === 'qq' && (
            <p className={styles.fieldHelp}>
              QQ 邮箱请先在邮箱网页版开启 IMAP，并填写 16 位授权码，不要填写 QQ
              登录密码。授权码不会写入配置文件。
            </p>
          )}
          <label>
            邮箱类型
            <SelectField
              name="mailboxType"
              label="邮箱类型"
              value={preset}
              options={[
                { value: 'qq', label: 'QQ 邮箱' },
                { value: 'custom', label: '其他 IMAP 邮箱' },
              ]}
              onValueChange={(value) => {
                if (value === 'qq' || value === 'custom') setPreset(value);
              }}
            />
          </label>
          <label>
            完整邮箱地址
            <input
              type="email"
              value={address}
              onChange={(event) => {
                setAddress(event.target.value);
              }}
              required
            />
          </label>
          <label>
            {preset === 'qq' ? 'QQ 邮箱授权码' : '应用专用密码'}
            <span className={styles.secretInput}>
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                autoComplete="new-password"
                onChange={(event) => {
                  setPassword(event.target.value);
                }}
                required
              />
              <button
                type="button"
                className={styles.secretToggle}
                aria-label={showPassword ? '隐藏授权码' : '显示授权码'}
                aria-pressed={showPassword}
                onClick={() => {
                  setShowPassword((current) => !current);
                }}
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} size={18} />
              </button>
            </span>
          </label>
          {preset === 'custom' ? (
            <label>
              IMAP 主机
              <input
                value={host}
                onChange={(event) => {
                  setHost(event.target.value);
                }}
                required
              />
            </label>
          ) : null}
          <div className={styles.compactFields}>
            <label>
              端口
              <NumberField
                label="端口"
                required
                min="1"
                max="65535"
                value={port}
                onChange={(event) => {
                  setPort(event.target.value);
                }}
              />
            </label>
            <label>
              初次回溯天数
              <NumberField
                label="初次回溯天数"
                required
                min="1"
                max="365"
                value={lookback}
                onChange={(event) => {
                  setLookback(event.target.value);
                }}
              />
            </label>
          </div>
        </form>
      ) : null}
      <details className={styles.configLocation}>
        <summary>配置文件位置</summary>
        <code>{initial.configurationPath ?? '使用默认数据目录'}</code>
      </details>
      {showGmailSetup && gmailSetup && (
        <GmailSetupDialog
          redirectUri={gmailSetup}
          returnFocusTo={menuTrigger.current}
          onImport={(file) => startOAuth('gmail', file)}
          onClose={() => {
            setShowGmailSetup(false);
          }}
        />
      )}
      {deletion && (
        <ConfirmDialog
          title="删除邮箱连接"
          confirmLabel="删除连接"
          busyLabel="正在删除…"
          danger
          returnFocusTo={deletion.trigger}
          onConfirm={() => deleteMailboxConnection(deletion.mailbox)}
          onClose={() => {
            setDeletion(null);
          }}
        >
          将停止同步 <strong>{deletion.mailbox.displayAddress}</strong>
          ，删除本地配置、撤销本机凭据并清除同步进度。已有申请记录和时间线会保留。
        </ConfirmDialog>
      )}
    </div>
  );
}

/** 将 OAuth 回调固定状态码转换为用户可操作的中文提示。 */
function oauthErrorMessage(code: string): string {
  if (code === 'authorization_cancelled') return '邮箱授权已取消。';
  if (code === 'network_temporary')
    return '无法连接邮箱服务，请检查 JobHunter 的网络或代理设置后重新授权。';
  if (code === 'not_configured') return 'OAuth 客户端尚未配置。';
  if (code === 'invalid_state' || code === 'invalid_callback')
    return '邮箱授权状态已失效，请重新发起连接。';
  return '邮箱授权失败，请检查 OAuth 配置后重试。';
}
