'use client';

import { useRef, useState, type ReactElement } from 'react';
import { ConfirmDialog } from '../components/confirm-dialog.js';
import { Icon } from '../components/ui-icon.js';
import styles from './gmail-setup-dialog.module.css';

/** 只在缺少 Gmail 客户端时展示。回调地址使用本机端口，优先展示当前访问的主机。 */
function callbackAddresses(redirectUri: string): string[] {
  const url = new URL(redirectUri);
  if (!['localhost', '127.0.0.1'].includes(url.hostname)) return [redirectUri];
  const hosts =
    window.location.hostname === 'localhost'
      ? ['localhost', '127.0.0.1']
      : ['127.0.0.1', 'localhost'];
  return hosts.map((host) => {
    url.hostname = host;
    return url.href;
  });
}

/** 从系统选择器取得文件引用，点击确认才交给本机授权入口，不解析或缓存文件内容。 */
export function GmailSetupDialog({
  redirectUri,
  returnFocusTo,
  onImport,
  onClose,
}: {
  readonly redirectUri: string;
  readonly returnFocusTo: HTMLElement | null;
  readonly onImport: (file: File) => Promise<void>;
  readonly onClose: () => void;
}): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const [filename, setFilename] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const addresses = callbackAddresses(redirectUri);

  /** 原生模态层覆盖全局通知，复制结果直接在对应地址旁反馈。 */
  const copyAddress = async (address: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(address);
    } catch {
      setCopied('failed');
    }
  };
  return (
    <ConfirmDialog
      title="配置 Gmail"
      confirmLabel="导入并授权"
      busyLabel="正在导入…"
      returnFocusTo={returnFocusTo}
      onClose={onClose}
      onConfirm={() => {
        const file = input.current?.files?.[0];
        if (!file) throw new Error('请先选择 Google 客户端 JSON 文件。');
        if (!file.size || file.size > 32 * 1024)
          throw new Error('请选择非空且不超过 32 KB 的 JSON 文件。');
        return onImport(file);
      }}
    >
      <div className={styles.setup}>
        <p>
          用要同步的 Google 账号
          <a
            href="https://console.cloud.google.com/auth/overview/personal"
            target="_blank"
            rel="noopener noreferrer"
          >
            申请个人模式凭证
          </a>
          ，选择「Web 应用」，添加以下重定向地址。
        </p>
        {addresses.map((address) => (
          <div className={styles.address} key={address}>
            <code>{address}</code>
            <button
              type="button"
              className="button-secondary"
              aria-label={`复制 ${new URL(address).hostname} 回调地址`}
              onClick={() => {
                void copyAddress(address);
              }}
            >
              <Icon name={copied === address ? 'check' : 'copy'} size={16} />
            </button>
          </div>
        ))}
        {copied === 'failed' && <p role="alert">请选中地址后手动复制。</p>}
        <p>
          下载客户端 JSON，在同一项目中
          <a
            href="https://console.cloud.google.com/apis/library/gmail.googleapis.com"
            target="_blank"
            rel="noopener noreferrer"
          >
            启用 Gmail API
          </a>
          。
        </p>
        <input
          ref={input}
          hidden
          type="file"
          accept=".json,application/json"
          aria-label="Google 客户端 JSON"
          onChange={(event) => {
            setFilename(event.currentTarget.files?.[0]?.name ?? '');
          }}
        />
        <button
          className="button-secondary"
          type="button"
          onClick={() => {
            input.current?.click();
          }}
        >
          <span className={styles.filename} title={filename || undefined}>
            {filename || '选择 JSON 文件'}
          </span>
        </button>
      </div>
    </ConfirmDialog>
  );
}
