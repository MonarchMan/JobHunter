'use client';

import { useEffect, type ReactElement } from 'react';
import { useSearchParams } from 'next/navigation.js';
import { useTableRouter } from '../components/lists/table-request.js';

const storageKey = 'jobhunter.jobs.filters';

/** 在用户启用偏好后保存并恢复职位筛选 URL。 */
export function JobsFilterMemory({ enabled }: Readonly<{ enabled: boolean }>): ReactElement | null {
  const router = useTableRouter();
  const parameters = useSearchParams().toString();

  useEffect(() => {
    if (!enabled) {
      try {
        localStorage.removeItem(storageKey);
      } catch {
        /* 存储不可用不影响 URL 筛选。 */
      }
      return;
    }
    // 筛选表单在首次展开时才挂载，按提交来源记录而不依赖初始 DOM。
    const save = (event: SubmitEvent): void => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || !form.matches('[data-job-filters]')) return;
      const parameters = new URLSearchParams();
      for (const [key, value] of new FormData(form).entries()) {
        if (typeof value === 'string' && value) parameters.set(key, value);
      }
      // 1、仅记忆官网筛选；裸 /jobs 始终默认官网，不由平台浏览历史覆盖。
      if (
        parameters.get('source') === 'platform' ||
        parameters.has('returnTo') ||
        parameters.has('taskId') ||
        parameters.has('sourceSlug')
      )
        return;
      try {
        localStorage.setItem(storageKey, parameters.toString());
      } catch {
        /* 存储不可用不影响提交。 */
      }
    };
    document.addEventListener('submit', save);
    if (!window.location.search) {
      try {
        const saved = localStorage.getItem(storageKey);
        if (saved && new URLSearchParams(saved).get('source') !== 'platform')
          router.replace(`/jobs?${saved}`);
      } catch {
        /* 隐私模式下保留默认官网视图。 */
      }
    }
    return () => {
      document.removeEventListener('submit', save);
    };
  }, [enabled, router, parameters]);

  return null;
}
