'use client';

import { useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { usePathname, useSearchParams } from 'next/navigation.js';
import { usePageSnapshot } from '../../src/client/use-page-snapshot.js';
import type { JobsPageData } from '../../src/shared/jobs-list.js';
import { pageHref } from '../../src/shared/page-href.js';
import { canonicalSearch } from '../../src/client/query-client.js';
import { EmptyStateIcon } from '../components/empty-state-icon.js';
import { NavigationLink } from '../components/layout/navigation-pending.js';
import { ContextReturnLink } from '../components/layout/context-navigation.js';
import { JobsPagination } from './jobs-pagination.js';
import { JobsRefresh } from './jobs-refresh.js';
import { PageHeader } from '../components/layout/page-header.js';
import { JobsTable } from './jobs-table.js';
import styles from './page.module.css';
import { JobsFilterMemory } from './jobs-filter-memory.js';
import { JobSourceFilter } from './job-source-filter.js';
import { JobsFilters } from './jobs-filters.js';
import { DataTableLoading } from '../components/lists/data-table-loading.js';
import { TableLink, TableRequestScope } from '../components/lists/table-request.js';

/** 普通筛选、排序和翻页更新同一路径的 URL，保留浏览器历史、复制地址及原生链接。 */
export function JobsView({ initial }: { initial: JobsPageData }): ReactElement {
  const active = usePathname() === '/jobs';
  const current = useSearchParams().toString();
  const last = useRef(current);
  useLayoutEffect(() => {
    if (active) last.current = current;
  }, [active, current]);
  const raw = active ? current : last.current;
  const search = canonicalSearch(raw);
  const [manual, setManual] = useState(false);
  const result = usePageSnapshot(
    'jobs',
    search,
    '/api/jobs/list?' + search,
    search === initial.search ? initial : undefined,
    initial.generatedAt,
    active,
  );
  const { refetch } = result;
  const navigation = useMemo(
    () => ({
      push: (href: string) => {
        window.history.pushState(null, '', href);
      },
      replace: (href: string) => {
        window.history.replaceState(null, '', href);
      },
      refresh: () => {
        setManual(true);
        void refetch().finally(() => {
          setManual(false);
        });
      },
    }),
    [refetch],
  );
  const data = result.data ?? initial;
  const { query, hasFilters, clearHref, sourcesHref } = data;
  const position = useRef<{ key: string; top: number; href?: string; offset: number } | null>(null);
  // 1、返回同一结果时优先定位原来的职位，职位移出列表时回落到绝对位置。
  useLayoutEffect(() => {
    const saved = position.current;
    const links = (): HTMLAnchorElement[] =>
      Array.from(document.querySelectorAll<HTMLAnchorElement>('a[data-row-detail-link]'));
    if (saved?.key === data.search) {
      const row = saved.href ? links().find((link) => link.href === saved.href) : undefined;
      const target = row
        ? window.scrollY + row.getBoundingClientRect().top - saved.offset
        : saved.top;
      if (target !== window.scrollY) window.scrollTo(0, target);
    }
    return () => {
      // 页首离开时无需测量表格。只有滚动过的列表才保存首个可见职位作为锚点。
      const top = window.scrollY;
      position.current = { key: data.search, top, offset: 0 };
      if (top <= 0) return;
      for (const link of links()) {
        const rect = link.getBoundingClientRect();
        if (rect.bottom <= 0) continue;
        position.current = { key: data.search, top, href: link.href, offset: rect.top };
        break;
      }
    };
  }, [data.search]);
  if (result.isError && !result.data)
    return (
      <main id="main-content">
        <p role="alert">读取职位失败。</p>
        <button type="button" onClick={navigation.refresh}>
          重试
        </button>
      </main>
    );
  // 规范化的查询键仅用于复用数据，分页和返回链接按当前地址生成。
  const displaySearch = data.search === search ? raw : data.search;
  const pagination = (
    <JobsPagination
      total={data.page.total}
      pageSize={data.page.pageSize}
      currentPage={data.page.current}
      totalPages={data.page.totalPages}
      firstHref={
        '/jobs' + pageHref(Object.fromEntries(new URLSearchParams(displaySearch)), 'page', 1)
      }
    />
  );
  return (
    <TableRequestScope navigation={navigation} loading={result.isPlaceholderData || manual}>
      <main id={active ? 'main-content' : undefined} tabIndex={-1}>
        <ContextReturnLink />
        {result.isError && <p role="alert">读取职位失败，请刷新重试。</p>}
        <JobsFilterMemory enabled={data.remember} />
        <PageHeader title="职位列表">
          <div data-job-source-switcher>
            <JobSourceFilter field="source" value={query.sourceKind} />
          </div>
        </PageHeader>
        <JobsFilters
          open={hasFilters}
          formKey={data.formKey}
          source={query.sourceKind}
          provider={query.providerKey ?? ''}
          values={data.values}
          profiles={data.profiles}
          subfamilies={data.subfamilies}
          companies={data.companies}
          clearHref={clearHref}
        />
        <div className={styles.resultToolbar}>
          <p className={styles.resultSummary} aria-live="polite">
            {query.taskId ? '本次任务职位 · ' : query.sourceSlug ? '指定来源 · ' : ''}当前类别：
            {query.recruitmentCategory === 'all'
              ? '全部'
              : query.recruitmentCategory === 'campus'
                ? '校招'
                : query.recruitmentCategory === 'social'
                  ? '社招'
                  : '实习'}{' '}
            · 共 {data.page.total} 个职位
          </p>
          <div className={styles.resultActions}>
            {query.sourceKind === 'platform' && (
              <JobSourceFilter field="provider" value={query.providerKey ?? ''} />
            )}
            <JobsRefresh />
          </div>
        </div>
        {data.rows.length === 0 ? (
          <DataTableLoading>
            <section
              data-table-empty
              className="empty-state page-empty-state"
              aria-labelledby="jobs-empty-title"
            >
              <EmptyStateIcon name="search" />
              <h2 id="jobs-empty-title">没有符合条件的职位</h2>
              <p>
                {query.sourceKind === 'platform'
                  ? '尝试减少筛选条件，或前往招聘来源获取职位。'
                  : '尝试减少筛选条件，或先同步官网来源。'}
              </p>
              <div className="inline-actions">
                <TableLink className="button-secondary" href={clearHref}>
                  清除筛选
                </TableLink>
                <NavigationLink className="button-primary" href={sourcesHref}>
                  管理招聘来源
                </NavigationLink>
              </div>
            </section>
            {pagination}
          </DataTableLoading>
        ) : (
          <JobsTable
            key={data.search}
            pagination={pagination}

            jobs={data.rows}
            search={displaySearch}
            profileVersionId={query.profileVersionId}
            sort={query.sort}
            direction={query.direction ?? 'desc'}
          />
        )}
      </main>
    </TableRequestScope>
  );
}
