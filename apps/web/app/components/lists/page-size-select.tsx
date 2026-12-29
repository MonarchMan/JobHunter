'use client';

import { memo, type ReactElement } from 'react';
import { usePathname } from 'next/navigation.js';
import { pageSizes } from '../../../src/shared/page-size.js';
import { useTableRouter } from './table-request.js';
import { RouteSelectField } from '../forms/route-select-field.js';
import styles from './pagination.module.css';

/** 修改当前列表的数量与页码，保留筛选和其他列表的分页状态。 */
export const PageSizeSelect = memo(function PageSizeSelect({
  pageSize,
  sizeOptions = pageSizes,
  createHref,
  pageParameter,
  sizeParameter,
  label,
  local,
  scrollTargetId,
}: Readonly<{
  local?: boolean;
  scrollTargetId?: string | undefined;
  pageSize: number;
  sizeOptions?: readonly number[] | undefined;
  createHref?: ((size: number) => string) | undefined;
  pageParameter: string;
  sizeParameter: string;
  label: string;
}>): ReactElement {
  const router = useTableRouter();
  const pathname = usePathname();
  return (
    <div className={styles.pageSize}>
      <RouteSelectField
        name={sizeParameter}
        label={`${label}每页数量`}
        value={String(pageSize)}
        options={sizeOptions.map((size) => ({
          value: String(size),
          label: `${String(size)} 条/页`,
        }))}
        onValueChange={(value) => {
          let href: string;
          if (createHref) href = createHref(Number(value));
          else {
            // 切换数量时才需要其他筛选条件，输入关键词时不必更新整个下拉。
            const query = new URLSearchParams(window.location.search);
            query.set(sizeParameter, value);
            query.delete(pageParameter);
            query.delete('cursor');
            href = `${pathname}?${query.toString()}`;
          }
          if (local) window.history.pushState(null, '', href);
          else if (scrollTargetId) router.push(`${href}#${scrollTargetId}`, { scroll: true });
          else router.push(href, { scroll: false });
        }}
      />
    </div>
  );
});
