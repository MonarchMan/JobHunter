'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { JobsFilterForm } from './jobs-filter-form.js';
import { DeferredDetails } from '../components/layout/deferred-details.js';
import { SectionLoading } from '../components/layout/section-loading.js';
import type { JobsFilterFields } from '../../src/shared/jobs-list.js';
import styles from './page.module.css';

/** 仅在第一次展开后加载代码，模块就绪立即挂载，收起时保留已输入的条件。 */
function Form(fields: JobsFilterFields): ReactElement {
  const [Ready, setReady] = useState<typeof JobsFilterForm>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (failed) return;
    let active = true;
    void import('./jobs-filter-form.js').then(
      ({ JobsFilterForm }) => {
        if (active) setReady(() => JobsFilterForm);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [failed]);
  if (Ready) return <Ready {...fields} />;
  if (failed)
    return (
      <button
        type="button"
        onClick={() => {
          setFailed(false);
        }}
      >
        重新加载职位筛选
      </button>
    );
  return <SectionLoading label="正在加载职位筛选" />;
}

/** 收起时不求值表单模块；展开后的等待只占筛选区，不替换职位结果。 */
export function JobsFilters({
  open,
  ...fields
}: JobsFilterFields & { readonly open: boolean }): ReactElement {
  return (
    <DeferredDetails
      className={styles.filterPanel}
      open={open}
      summary={open ? '筛选职位 · 已设置条件' : '筛选职位'}
    >
      <Form {...fields} />
    </DeferredDetails>
  );
}
