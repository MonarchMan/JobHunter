'use client';

import { useTransition, type ReactElement } from 'react';
import { startupControl } from '../../src/client/startup-clicks.js';
import { useTablePending, useTableRouter } from '../components/lists/table-request.js';

export function JobsRefresh(): ReactElement {
  const router = useTableRouter();
  const [local, startTransition] = useTransition();
  const pending = useTablePending() || local;
  return (
    <div className="jobs-refresh">
      <button
        {...startupControl}
        type="button"
        className="button-muted"
        disabled={pending}
        onClick={() => {
          startTransition(() => {
            router.refresh();
          });
        }}
      >
        {pending ? '正在刷新…' : '刷新职位'}
      </button>
      <span className="sr-only" aria-live="polite">
        {pending ? '正在刷新职位列表' : '职位列表已更新'}
      </span>
    </div>
  );
}
