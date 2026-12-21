'use client';

import {
  memo,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react';
import { SearchButton } from '../components/forms/search-button.js';
import { NavigationForm } from '../components/forms/navigation-form.js';
import { TableLink, useTablePending, useTableRouter } from '../components/lists/table-request.js';
import { SelectField } from '../components/forms/select-field.js';
import { MultiSelectField } from '../components/forms/multi-select-field.js';
import { NumberField } from '../components/forms/number-field.js';
import type { JobsFilterFields } from '../../src/shared/jobs-list.js';
import styles from './page.module.css';

/** 把重复提交保护留在表单外壳，等待期间复用整组筛选控件和输入草稿。 */
function FilterSubmission({
  children,
  form,
}: {
  children: ReactNode;
  form: Ref<HTMLFormElement>;
}): ReactElement {
  const router = useTableRouter();
  const pending = useTablePending();
  return (
    <NavigationForm
      ref={form}
      className={styles.filters}
      action="/jobs"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const query = new URLSearchParams();
        for (const [name, value] of new FormData(event.currentTarget)) {
          if (typeof value === 'string') query.append(name, value);
        }
        router.push(`/jobs?${query.toString()}`);
      }}
      aria-label="职位筛选"
      noValidate
      data-job-filters
    >
      {children}
    </NavigationForm>
  );
}

/** 只有提交按钮需要跟随筛选请求的状态变化。 */
function FilterSubmitButton(): ReactElement {
  return <SearchButton busy={useTablePending()} />;
}

/** 同页提交只更新结果。历史导航、清除或返回值被规范化时，按目标快照恢复草稿。 */
export function JobsFilterForm({ formKey, values, ...options }: JobsFilterFields): ReactElement {
  const form = useRef<HTMLFormElement>(null);
  const previousKey = useRef(formKey);
  const [initial, setInitial] = useState({ reset: 0, values });
  useLayoutEffect(() => {
    if (previousKey.current === formKey || !form.current) return;
    previousKey.current = formKey;
    // 以真实提交值比较，覆盖原生输入、组合框和下拉框；仅翻页不重置草稿。
    const current = new FormData(form.current);
    if (Object.entries(values).some(([name, value]) => (current.get(name) ?? '') !== value)) {
      setInitial((last) => ({ reset: last.reset + 1, values }));
    }
  }, [formKey, values]);
  return (
    <FilterSubmission form={form}>
      <FilterControls key={initial.reset} {...options} values={initial.values} />
    </FilterSubmission>
  );
}

/** 原生输入和下拉框各自持有草稿，只在需要重置时重新初始化。 */
function Fields({
  source,
  provider,
  values,
  profiles,
  subfamilies,
  companies,
  clearHref,
}: Omit<JobsFilterFields, 'formKey'>): ReactElement {
  return (
    <>
      <input type="hidden" name="source" value={source} />
      {['sourceSlug', 'taskId', 'returnTo'].map((name) =>
        values[name] ? <input key={name} type="hidden" name={name} value={values[name]} /> : null,
      )}
      {source === 'platform' && provider && (
        <input type="hidden" name="provider" value={provider} />
      )}
      <div className={styles.selectRow}>
        <label>
          招聘类别
          <SelectField
            name="category"
            label="招聘类别"
            defaultValue={values.category}
            options={[
              { value: 'all', label: '全部' },
              { value: 'internship', label: '实习' },
              { value: 'campus', label: '校招' },
              { value: 'social', label: '社招' },
            ]}
          />
        </label>
        <label>
          职位类别
          <SelectField
            name="subfamily"
            label="职位类别"
            defaultValue={values.subfamily ?? ''}
            options={[
              { value: '', label: '全部' },
              ...subfamilies.map((subfamily) => ({
                value: subfamily,
                label: subfamily,
              })),
            ]}
          />
        </label>
        <label>
          状态
          <SelectField
            name="status"
            label="状态"
            defaultValue={values.status ?? ''}
            options={[
              { value: '', label: '在招和待确认' },
              { value: 'active', label: '仅在招' },
              { value: 'stale', label: '仅待确认' },
              { value: 'closed', label: '仅已关闭' },
              { value: 'active,stale,closed', label: '全部' },
            ]}
          />
        </label>
        <label>
          排序
          <SelectField
            name="sort"
            label="排序"
            defaultValue={values.sort}
            options={[
              { value: 'updated_desc', label: '最近更新' },
              { value: 'published_desc', label: '最近发布' },
              { value: 'score_desc', label: '匹配分数' },
            ]}
          />
        </label>
        <label className={styles.mobileSortDirection}>
          排序方向
          <SelectField
            name="direction"
            label="排序方向"
            defaultValue={values.direction}
            options={[
              { value: 'desc', label: '降序' },
              { value: 'asc', label: '升序' },
            ]}
          />
        </label>
        <label>
          个人资料版本
          <SelectField
            name="profile"
            label="个人资料版本"
            defaultValue={values.profile}
            options={[{ value: '', label: '不使用资料匹配' }, ...profiles]}
          />
        </label>
        <label className={styles.companyField}>
          公司
          <MultiSelectField
            name="company"
            label="公司"
            allLabel="全部公司"
            separator=","
            defaultValue={(values.company ?? '').split(',').filter(Boolean)}
            options={companies.map((company) => ({ value: company, label: company }))}
          />
        </label>
      </div>
      <div className={styles.inputRow}>
        <label>
          关键词
          <input name="q" defaultValue={values.q ?? ''} placeholder="Agent、大模型应用…" />
        </label>
        <label>
          地点
          <input name="location" defaultValue={values.location ?? ''} placeholder="北京,深圳" />
        </label>
        <label className={styles.scoreField}>
          最低分
          <NumberField
            label="最低分"
            name="minScore"
            min="0"
            max="100"
            defaultValue={values.minScore ?? ''}
          />
        </label>
        <div className={styles.filterActions}>
          <FilterSubmitButton />
          <TableLink className="button-secondary" href={clearHref}>
            清除
          </TableLink>
        </div>
      </div>
    </>
  );
}

/** 查询快照会重建选项数组；内容相同时保留已加载的控件及键盘焦点。 */
const FilterControls = memo(
  Fields,
  (before, after) =>
    before.values === after.values &&
    before.source === after.source &&
    before.provider === after.provider &&
    before.clearHref === after.clearHref &&
    before.profiles.length === after.profiles.length &&
    before.profiles.every(
      (item, index) =>
        item.value === after.profiles[index]?.value && item.label === after.profiles[index].label,
    ) &&
    before.companies.length === after.companies.length &&
    before.companies.every((item, index) => item === after.companies[index]) &&
    before.subfamilies.length === after.subfamilies.length &&
    before.subfamilies.every((item, index) => item === after.subfamilies[index]),
);
