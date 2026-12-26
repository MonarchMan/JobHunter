import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { Pagination } from './pagination.js';
import { Icon } from '../ui-icon.js';
import { TableLink } from './table-request.js';
import { DataTableLoading } from './data-table-loading.js';
import styles from './data-table.module.css';

/** 普通列可直接传标题；交互列提供自定义内容或目标排序链接。 */
export type TableColumn =
  | string
  | {
      label: string;
      className?: string | undefined;
      content?: ReactNode;
      sort?: { direction: 'asc' | 'desc' | undefined; nextDirection: 'asc' | 'desc'; href: string };
    };

function TableHeading({ column }: { column: TableColumn }): ReactElement {
  const { label, content, sort, className } =
    typeof column === 'string' ? { label: column } : column;
  const action = sort && `按${label}${sort.nextDirection === 'asc' ? '升序' : '降序'}排列`;
  return (
    <th
      scope="col"
      role="columnheader"
      className={className}
      aria-label={sort ? label : undefined}
      aria-sort={
        sort?.direction === 'asc'
          ? 'ascending'
          : sort?.direction === 'desc'
            ? 'descending'
            : undefined
      }
    >
      {sort ? (
        <span className={styles.sortHeading}>
          {label}
          <TableLink
            className={styles.sortControl}
            href={sort.href}
            scroll={false}
            aria-label={action}
            title={action}
            data-direction={sort.direction}
          >
            <Icon name="chevronUp" />
            <Icon name="chevronDown" />
          </TableLink>
        </span>
      ) : (
        (content ?? label)
      )}
    </th>
  );
}

/** 共享列表负责表头、滚动和分页，业务行保留各自的交互与响应式布局。 */
export function DataTable({
  label,
  columns,
  children,
  empty,
  pagination,
  tableClassName,
  scrollClassName,
  tabIndex,
  loading,
  loadingClassName,
  onBodyClick,
  ...attributes
}: {
  label: string;
  columns: readonly TableColumn[];
  children: ReactNode;
  empty?: ReactNode;
  pagination?: ComponentProps<typeof Pagination> | ReactElement | undefined;
  tableClassName?: string | undefined;
  scrollClassName?: string | undefined;
  /** 横向滚动的列表可显式加入键盘焦点顺序，即使当前无数据也能查看全部表头。 */
  tabIndex?: 0;
  loading?: boolean;
  loadingClassName?: string;
  onBodyClick?: ComponentProps<'tbody'>['onClick'];
}): ReactElement {
  const content = (
    <>
      <div
        {...attributes}
        data-table-scroll
        tabIndex={tabIndex}
        role={tabIndex === 0 ? 'region' : undefined}
        aria-label={tabIndex === 0 ? label : undefined}
        className={[styles.scroll, scrollClassName].filter(Boolean).join(' ')}
      >
        <table role="table" aria-label={label} className={tableClassName}>
          <thead role="rowgroup">
            <tr role="row">
              {columns.map((column) => (
                <TableHeading
                  key={typeof column === 'string' ? column : column.label}
                  column={column}
                />
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup" onClick={onBodyClick}>
            {empty ? (
              <tr role="row">
                <td role="cell" colSpan={columns.length} className={styles.empty}>
                  {empty}
                </td>
              </tr>
            ) : (
              children
            )}
          </tbody>
        </table>
      </div>
      {pagination && ('createHref' in pagination ? <Pagination {...pagination} /> : pagination)}
    </>
  );
  return loading === undefined ? (
    content
  ) : (
    <DataTableLoading loading={loading} loadingClassName={loadingClassName}>
      {content}
    </DataTableLoading>
  );
}
