'use client';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useRouter } from 'next/navigation.js';
import type { readOfficialSources } from '../../src/server/official-sources.js';
import { usePageSnapshot } from '../../src/client/use-page-snapshot.js';
import {
  officialSourceSearch,
  sourcePageRowOptions,
} from '../../src/shared/official-source-pagination.js';
import { pageSizes } from '../../src/shared/page-size.js';
import { EmptyStateIcon } from '../components/empty-state-icon.js';
import { NavigationLink } from '../components/layout/navigation-pending.js';
import { Pagination } from '../components/lists/pagination.js';
import { CompanySourceCard } from './company-source-card.js';
import { SourceChannelSyncAction } from './source-actions.js';
import styles from './page.module.css';

/** 更新公司和渠道时保留展开的卡片与编辑状态。 */
export function OfficialSources({
  initial,
  at,
}: {
  initial: ReturnType<typeof readOfficialSources>;
  at: number;
}): ReactElement {
  const { syncReady, activeSyncChannel, companies, sourcePage, pageRows, total, channelIds } =
    usePageSnapshot('sources', initial.search, '/api/sources/list?' + initial.search, initial, at)
      .data ?? initial;
  const router = useRouter();
  const grid = useRef<HTMLDivElement>(null);
  const [layoutColumns, setLayoutColumns] = useState(0);
  const hasCompanies = companies.length > 0;
  const { pageSize, current } = sourcePage;
  const pageColumns = pageSize / pageRows;
  const isLegacySize = !Number.isInteger(pageColumns);
  const sizeOptions: readonly number[] = isLegacySize
    ? pageSizes
    : sourcePageRowOptions.map((rows) => rows * pageColumns);

  useEffect(() => {
    const element = grid.current;
    if (!element) return;
    // auto-fill 保留末页的空轨道；读取实际轨道也能反映侧栏和浏览器缩放带来的布局变化。
    const measure = (): void => {
      const tracks = getComputedStyle(element).gridTemplateColumns;
      if (tracks !== 'none') setLayoutColumns(tracks.trim().split(/\s+/).length);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [hasCompanies]);

  useEffect(() => {
    const size = layoutColumns * pageRows;
    if (!hasCompanies || !size || size === pageSize) return;
    // 自动适配时保留当前页的首项所在位置，且不增加一条浏览器历史。
    const page = Math.floor(((current - 1) * pageSize) / size) + 1;
    router.replace(`/sources?${officialSourceSearch(page, size, pageRows)}`, { scroll: false });
  }, [current, hasCompanies, layoutColumns, pageRows, pageSize, router]);

  return (
    <>
      {total > 0 ? (
        <div className={styles.syncAll}>
          <SourceChannelSyncAction
            channelIds={channelIds}
            contextLabel="全部官网来源"
            actionLabel="全部同步"
            syncReady={syncReady}
          />
        </div>
      ) : null}
      <div className={styles.panel}>
        {!syncReady ? (
          <section
            id="source-sync-prerequisite"
            className={styles.prerequisite}
            aria-labelledby="source-sync-prerequisite-title"
          >
            <div>
              <h2 id="source-sync-prerequisite-title">确认目标岗位后再同步</h2>
              <p>请先在个人资料中填写并保存目标岗位，系统确认职位大类后才会开始同步。</p>
            </div>
            <NavigationLink className="button-primary" href="/my?tab=profile#resume-intention">
              去确认目标岗位
            </NavigationLink>
          </section>
        ) : null}
        {!hasCompanies ? (
          <section className="empty-state page-empty-state" aria-labelledby="sources-empty-title">
            <EmptyStateIcon name="sources" />
            <h2 id="sources-empty-title">还没有招聘来源</h2>
            <p>先用 CLI 初始化或导入招聘来源，回来后就能在这里管理同步和健康检查。</p>
            <NavigationLink className="button-primary" href="/">
              返回工作台
            </NavigationLink>
          </section>
        ) : (
          <>
            <div className={styles.list} data-source-list ref={grid}>
              {companies.map(([companyId, channels]) => (
                <CompanySourceCard
                  key={companyId}
                  channels={channels}
                  syncReady={syncReady}
                  activeSyncChannel={activeSyncChannel}
                />
              ))}
            </div>
            <Pagination
              total={sourcePage.total}
              pageSize={pageSize}
              pageSizeOptions={sizeOptions}
              currentPage={current}
              totalPages={sourcePage.totalPages}
              label="招聘来源分页"
              createHref={(page) =>
                `/sources?${officialSourceSearch(page, pageSize, isLegacySize ? undefined : pageRows)}`
              }
              createPageSizeHref={(size) =>
                `/sources?${officialSourceSearch(1, size, sourcePageRowOptions[sizeOptions.indexOf(size)])}`
              }
            />
          </>
        )}
      </div>
    </>
  );
}
