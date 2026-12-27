'use client';

import type { MailboxFolderOption } from '@jobhunter/recruitment/mail-application';
import { mailboxFolderLimit } from '@jobhunter/recruitment/mail-contracts';
import { useEffect, useState, type ReactElement } from 'react';
import { mutationHeaders } from '../../src/client/csrf.js';
import { MultiSelectField } from '../components/forms/multi-select-field.js';
import styles from './settings-details.module.css';

/** 目录归当前邮箱的编辑区所有，选择由统一保存表单管理。 */
interface MailboxFolderFieldProperties {
  readonly mailboxKey: string;
  readonly value: readonly string[];
  readonly onChange: (value: readonly string[]) => void;
}

/** 目录只影响选项，异步加载、重试及远端目录消失均不得改写用户草稿。 */
export function MailboxFolderField({
  mailboxKey,
  value,
  onChange,
}: MailboxFolderFieldProperties): ReactElement {
  const [folders, setFolders] = useState<readonly MailboxFolderOption[] | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    // 1、编辑区卸载时撤销请求，避免旧连接的结果覆盖其他邮箱。
    async function load(): Promise<void> {
      try {
        const headers = await mutationHeaders(false);
        signal.throwIfAborted();
        const response = await fetch(`/api/mailboxes/${encodeURIComponent(mailboxKey)}/folders`, {
          method: 'POST',
          cache: 'no-store',
          headers,
          signal,
        });
        if (!response.ok) throw new Error();
        const body = (await response.json()) as { data: { folders: MailboxFolderOption[] } };
        signal.throwIfAborted();
        setFolders(body.data.folders);
      } catch {
        if (!signal.aborted) setFolders([]);
      }
    }
    void load();
    return () => {
      controller.abort();
    };
  }, [mailboxKey, attempt]);

  // 2、保留已保存但暂未返回的选项，用户可以主动移除，移除后不再列为可选目录。
  const options = new Map(folders?.map(({ id, displayName }) => [id, displayName]));
  for (const id of value) {
    if (!options.has(id)) options.set(id, id === 'INBOX' || id === 'inbox' ? '收件箱' : id);
  }
  return (
    <div className={styles.mailboxFolders}>
      <div className={styles.mailboxFolderHeading}>
        文件夹
        {folders === null ? (
          <span role="status">加载中</span>
        ) : folders.length === 0 ? (
          <button
            type="button"
            aria-label="重新获取文件夹"
            title="文件夹获取失败，点击重试"
            onClick={() => {
              setFolders(null);
              setAttempt((current) => current + 1);
            }}
          >
            重试
          </button>
        ) : null}
      </div>
      <MultiSelectField
        name="mailbox-folders"
        label="文件夹"
        compact
        required
        maxSelected={mailboxFolderLimit}
        options={Array.from(options, ([id, label]) => ({ value: id, label }))}
        disabled={!folders?.length}
        value={value}
        onValueChange={onChange}
      />
    </div>
  );
}
