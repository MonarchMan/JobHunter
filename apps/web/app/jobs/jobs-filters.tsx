'use client';

import type { ReactElement } from 'react';
import NextDynamic from 'next/dynamic.js';
import { DeferredDetails } from '../components/layout/deferred-details.js';
import { SectionLoading } from '../components/layout/section-loading.js';
import type { JobsFilterFields } from './jobs-filter-types.js';
import styles from './page.module.css';

const dynamic = NextDynamic as unknown as typeof NextDynamic.default;
// 表单准备好后一次性接入，避免先展示尚未水合的控件而丢失首次键盘或指针操作。
const Form = dynamic(
  () => import('./jobs-filter-form.js').then((module) => module.JobsFilterForm),
  {
    ssr: false,
    loading: () => <SectionLoading label="正在加载职位筛选" />,
  },
);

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
