'use client';
import type { ReactElement } from 'react';
import type { readOfficialSources } from '../../src/server/official-sources.js';
import { usePageSnapshot } from '../../src/client/use-page-snapshot.js';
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
  const { syncReady, activeSyncChannel, companies, sourcePage, total, channelIds } =
    usePageSnapshot('sources', initial.search, '/api/sources/list?' + initial.search, initial, at)
      .data ?? initial;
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
        {companies.length === 0 ? (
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
            <div className={styles.list} data-source-list>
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
              pageSize={sourcePage.pageSize}
              currentPage={sourcePage.current}
              totalPages={sourcePage.totalPages}
              label="招聘来源分页"
              createHref={(page) =>
                `/sources?${new URLSearchParams({ page: String(page), pageSize: String(sourcePage.pageSize) }).toString()}`
              }
            />
          </>
        )}
      </div>
    </>
  );
}
