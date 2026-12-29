'use client';

import { useRouter } from 'next/navigation.js';
import type { ResumeTemplateKey } from '@jobhunter/user/templates';
import type { ReactElement } from 'react';
import { useState, useTransition } from 'react';
import { mutationHeaders } from '../../src/client/csrf.js';
import { SelectField } from '../components/forms/select-field.js';
import styles from './resume-template-entry.module.css';

/** 模板选项由服务端取自模板目录，浏览器只接收可选键与名称。 */
export function ResumeTemplateEntry({
  profileId,
  options,
  dirty,
}: Readonly<{
  profileId: string;
  options: readonly { value: ResumeTemplateKey; label: string }[];
  dirty: boolean;
}>): ReactElement {
  const router = useRouter();
  const [templateKey, setTemplateKey] = useState<ResumeTemplateKey>('technical-blueprint');
  const [saving, setSaving] = useState(false);
  const [navigating, startNavigation] = useTransition();
  const busy = saving || navigating;
  const [error, setError] = useState<string | null>(null);

  const openStudio = async (): Promise<void> => {
    // 制作页使用已保存版本并通过程序跳转，离开确认必须先于草稿创建。
    if (dirty && !window.confirm('简历尚未保存，确定放弃修改并使用已保存的版本导出吗？')) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch('/api/resume-drafts', {
        method: 'POST',
        headers: await mutationHeaders(),
        body: JSON.stringify({ profileId, templateKey }),
      });
      const body = (await response.json()) as {
        data?: { draft?: { id?: string } };
        error?: { message?: string };
      };
      if (!response.ok || !body.data?.draft?.id)
        throw new Error(body.error?.message ?? '无法打开简历制作页。');
      // 仅传递入口标识，返回时复用已经访问过的资料路由。
      const from = window.location.pathname === '/my' ? '?from=my' : '';
      const href = `/resume-studio/${encodeURIComponent(body.data.draft.id)}${from}`;
      startNavigation(() => {
        router.push(href);
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法打开简历制作页。');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.root} data-resume-template-entry>
      <SelectField
        name="resumeTemplate"
        label="简历模板"
        value={templateKey}
        options={options}
        onValueChange={(value) => {
          setTemplateKey(value as ResumeTemplateKey);
        }}
      />
      <button
        type="button"
        className="button-secondary"
        disabled={busy}
        aria-busy={busy}
        onClick={() => void openStudio()}
      >
        {busy ? '正在打开…' : '导出'}
      </button>
      {error ? (
        <span className={styles.error} role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
