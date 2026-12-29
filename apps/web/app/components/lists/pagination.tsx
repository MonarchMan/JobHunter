import type { ReactElement } from 'react';
import { TableLink } from './table-request.js';
import { PageSizeSelect } from './page-size-select.js';
import styles from './pagination.module.css';

interface PaginationProperties {
  readonly currentPage: number;
  readonly totalPages: number;
  readonly total: number;
  readonly createHref: (page: number) => string;
  readonly label: string;
  readonly pageSize: number;
  readonly pageSizeOptions?: readonly number[];
  readonly createPageSizeHref?: (size: number) => string;
  readonly pageParameter?: string;
  readonly sizeParameter?: string;
  readonly scrollTargetId?: string;
  /** 仅限已持有完整数据、可从 URL 恢复当前页的本地列表。 */
  readonly local?: boolean;
}

function pageItems(currentPage: number, totalPages: number): readonly (number | 'ellipsis')[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);
  const pages = new Set<number>([
    1,
    totalPages,
    currentPage - 2,
    currentPage - 1,
    currentPage,
    currentPage + 1,
    currentPage + 2,
  ]);
  const visible = [...pages]
    .filter((page) => page >= 1 && page <= totalPages)
    .sort((a, b) => a - b);
  const result: (number | 'ellipsis')[] = [];
  visible.forEach((page, index) => {
    const previous = visible[index - 1];
    if (previous !== undefined && page - previous > 1) result.push('ellipsis');
    result.push(page);
  });
  return result;
}

export function Pagination({
  currentPage,
  totalPages,
  total,
  createHref,
  label,
  pageSize,
  pageSizeOptions,
  createPageSizeHref,
  pageParameter = 'page',
  sizeParameter = 'pageSize',
  scrollTargetId,
  local = false,
}: PaginationProperties): ReactElement {
  return (
    <nav className={styles.pagination} aria-label={label}>
      <span className={styles.summary}>共 {total} 条</span>
      <div className={styles.pages}>
        {pageItems(currentPage, totalPages).map((item, index) =>
          item === 'ellipsis' ? (
            <span className={styles.ellipsis} key={`ellipsis-${String(index)}`} aria-hidden="true">
              …
            </span>
          ) : (
            <TableLink
              local={local}
              className={item === currentPage ? styles.current : undefined}
              href={scrollTargetId ? `${createHref(item)}#${scrollTargetId}` : createHref(item)}
              scroll={Boolean(scrollTargetId)}
              key={item}
              aria-current={item === currentPage ? 'page' : undefined}
            >
              {item}
            </TableLink>
          ),
        )}
      </div>
      <div className={styles.details}>
        <PageSizeSelect
          local={local}
          scrollTargetId={scrollTargetId}
          pageSize={pageSize}
          sizeOptions={pageSizeOptions}
          createHref={createPageSizeHref}
          pageParameter={pageParameter}
          sizeParameter={sizeParameter}
          label={label}
        />
      </div>
    </nav>
  );
}
