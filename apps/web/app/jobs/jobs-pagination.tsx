'use client';

import { memo, type ReactElement } from 'react';
import { Pagination } from '../components/lists/pagination.js';

/** 服务端只传无页码的筛选地址和页数；在本地生成可直接访问的分页链接。 */
export const JobsPagination = memo(function JobsPagination({
  firstHref,
  ...page
}: {
  firstHref: string;
  currentPage: number;
  totalPages: number;
  total: number;
  pageSize: number;
}): ReactElement {
  const prefix = firstHref.includes('?') ? '&' : '?';
  return (
    <Pagination
      {...page}
      label="职位分页"
      createHref={(number) =>
        number === 1 ? firstHref : `${firstHref}${prefix}page=${String(number)}`
      }
    />
  );
});
