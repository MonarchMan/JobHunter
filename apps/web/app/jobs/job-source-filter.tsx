'use client';

import { useSearchParams } from 'next/navigation.js';
import { useTableRouter } from '../components/lists/table-request.js';
import type { ReactElement } from 'react';
import { RouteSelectField } from '../components/forms/route-select-field.js';
import { platformOptions } from '../components/forms/platform-options.js';

/** 来源切换只查询本地职位；重置不适用于新来源的类别、公司和分页。 */
export function JobSourceFilter({
  field,
  value,
}: Readonly<
  { field: 'source'; value: 'official' | 'platform' } | { field: 'provider'; value: string }
>): ReactElement {
  const router = useTableRouter();
  const parameters = useSearchParams();
  const change = (selection: string): void => {
    // 1、来源是已提交 URL 状态，不因重新渲染触发上游采集。
    const next = new URLSearchParams(parameters.toString());
    for (const name of ['page', 'cursor', 'company']) next.delete(name);
    if (field === 'source') {
      next.delete('category');
      next.delete('provider');
    }
    if (selection) next.set(field, selection);
    else next.delete(field);
    router.push(`/jobs?${next.toString()}`);
  };
  return (
    <RouteSelectField
      name={field}
      label={field === 'source' ? '来源类型' : '招聘平台'}
      value={value}
      onValueChange={change}
      options={
        field === 'source'
          ? [
              { value: 'official', label: '官网来源' },
              { value: 'platform', label: '招聘平台' },
            ]
          : [{ value: '', label: '全部平台' }, ...platformOptions]
      }
    />
  );
}
