'use client';

import type { JobRowData } from '../../src/shared/jobs-list.js';
import type { WebJobQuery } from '@jobhunter/matching/contracts/web';
import type { FocusEvent, MouseEvent, ReactElement } from 'react';
import { createContext, memo, useCallback, useContext, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation.js';
import { startupControl } from '../../src/client/startup-clicks.js';
import { JobScoreAction } from './job-score-action.js';
import { JobStatus } from './job-status.js';
import { Icon } from '../components/ui-icon.js';
import { TruncatedText } from '../components/lists/truncated-text.js';
import { CompanyLogo } from '../components/company-logo.js';
import { DataTable, type TableColumn } from '../components/lists/data-table.js';
import { selectionClick, tableRowClick } from '../components/lists/table-row-activation.js';
import styles from './jobs-table.module.css';
import { scoreBand } from './score-band.js';

/** 筛选条件变化时只需刷新详情链接的返回地址。 */
const DetailQuery = createContext('');

/** 分数链接在桌面和移动端使用一致的契合度档位，同时保留详情入口。 */
function JobScoreLink({
  score,
  jobId,
  jobTitle,
}: Readonly<{
  score: number | null;
  jobId: string;
  jobTitle: string;
}>): ReactElement {
  const suffix = useContext(DetailQuery);
  const band = scoreBand(score);
  const router = useRouter();
  const [pending, start] = useTransition();
  const href = `/jobs/${encodeURIComponent(jobId)}?${suffix}`;
  return (
    <a
      className={styles.detailLink}
      href={href}
      draggable={false}
      onClick={(event) => {
        if (selectionClick(event)) {
          event.preventDefault();
          return;
        }
        // 行链接不预取，只为实际点击的详情启动路由事务。修饰键与新标签继续交给浏览器。
        if (
          !plainClick(event) ||
          event.currentTarget.target ||
          event.currentTarget.hasAttribute('download')
        )
          return;
        event.preventDefault();
        start(() => {
          router.push(href);
        });
      }}
      data-row-detail-link
      data-score-band={band.key}
      aria-label={`查看职位详情：${jobTitle}`}
      aria-busy={pending}
      aria-description={band.label}
      title={band.label}
    >
      {score === null ? '—' : `${score.toFixed(1)} 分`}
    </a>
  );
}

/** 只有未被其他控件处理的普通激活才在当前文档导航。 */
function plainClick(event: MouseEvent<HTMLElement>): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

/** 表格行与移动记录卡的指针增强；真正的链接仍负责键盘和路由语义。 */
function openLinkedRow(event: MouseEvent<HTMLElement>): void {
  const target = event.target;
  if (!(target instanceof Element) || !tableRowClick(event)) return;
  // 复用原生链接，其冒泡由公共行点击条件拦截。
  const row = target.closest('tr');
  if (row?.parentElement === event.currentTarget)
    row.querySelector<HTMLAnchorElement>('a[data-row-detail-link]')?.click();
}

/** 浏览器可能只露出已聚焦按钮的一部分，按最近边缘滚动，让投递和评分操作完整可见。 */
function revealJobAction({ currentTarget, target }: FocusEvent<HTMLTableCellElement>): void {
  // 排除弹层中的焦点和正在按下的控件，避免鼠标松开前按钮移位。
  if (!currentTarget.contains(target) || target.matches(':active')) return;
  target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function JobsTable({
  jobs,
  search,
  profileVersionId,
  sort,
  direction,
  pagination,
}: Readonly<{
  jobs: readonly JobRowData[];
  search: string;
  profileVersionId: string | undefined;
  sort: WebJobQuery['sort'];
  direction: 'asc' | 'desc';
  pagination: ReactElement;
}>): ReactElement {
  const dateSort = sort === 'updated_desc' ? 'updated_desc' : 'published_desc';
  const dateLabel = dateSort === 'updated_desc' ? '更新时间' : '发布时间';
  // 首次勾选后才独立布局选择列。清空时保留空集合，避免屏外复选框再次影响正文查找。
  const [selected, setSelected] = useState<ReadonlySet<string>>();
  /** 表头切换保留筛选条件，并从新排序的第一页开始。 */
  const sortHeading = (field: WebJobQuery['sort'], label: string): TableColumn => {
    const active = field === sort;
    const nextDirection = active && direction === 'desc' ? 'asc' : 'desc';
    const query = new URLSearchParams(search);
    query.delete('page');
    query.delete('cursor');
    query.set('sort', field);
    query.set('direction', nextDirection);
    return {
      label,
      sort: {
        href: `/jobs?${query.toString()}`,
        direction: active ? direction : undefined,
        nextDirection,
      },
    };
  };
  /** 保留当前列表条件和评分画像，返回时不丢失用户的筛选上下文。 */
  const detailQuery = new URLSearchParams({ returnTo: search ? `/jobs?${search}` : '/jobs' });
  if (profileVersionId) detailQuery.set('profile', profileVersionId);
  const suffix = detailQuery.toString();
  const selectedIds = jobs.filter((job) => selected?.has(job.id)).map((job) => job.id);
  const allSelected = jobs.length > 0 && selectedIds.length === jobs.length;

  const toggleAll = (): void => {
    setSelected(allSelected ? new Set() : new Set(jobs.map((job) => job.id)));
  };
  const toggle = useCallback((jobId: string): void => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(jobId)) next.delete(jobId);
      else next.add(jobId);
      return next;
    });
  }, []);

  return (
    <>
      <div className={styles.selectionToolbar}>
        <label className={styles.mobileSelectAll}>
          <input
            type="checkbox"
            {...startupControl}
            checked={allSelected}
            onChange={toggleAll}
            aria-label="选择当前页全部职位"
          />
          全选
        </label>
        <span aria-live="polite">已选择 {selectedIds.length} 项</span>
        <JobScoreAction
          jobIds={selectedIds}
          profileVersionId={profileVersionId}
          label={`批量评分（${String(selectedIds.length)}）`}
        />
      </div>
      <DataTable
        loading={false}
        label="可投递职位列表"
        onBodyClick={openLinkedRow}
        tableClassName={selected ? styles.selectionStarted : undefined}
        scrollClassName={styles.tableScroll}
        pagination={pagination}
        columns={[
          {
            label: '选择职位',
            className: styles.selectionCell,
            content: (
              <>
                <span className="sr-only">选择职位</span>
                <input
                  type="checkbox"
                  {...startupControl}
                  checked={allSelected}
                  onChange={toggleAll}
                  aria-label="选择当前页全部职位"
                />
              </>
            ),
          },
          '职位',
          '公司',
          '地点',
          sortHeading('score_desc', '匹配分数'),
          sortHeading(dateSort, dateLabel),
          '操作',
        ]}
      >
        <DetailQuery.Provider value={suffix}>
          {jobs.map((job) => (
            <JobRow
              key={job.id}
              {...job}
              selected={selected?.has(job.id) ?? false}
              toggle={toggle}
              profileVersionId={profileVersionId}
              dateLabel={dateLabel}
            />
          ))}
        </DetailQuery.Provider>
      </DataTable>
    </>
  );
}

/** 选择、日期列、评分画像和职位展示值任何一项变化时更新对应行。 */
const JobRow = memo(function JobRow({
  selected,
  toggle,
  profileVersionId,
  dateLabel,
  ...job
}: Readonly<
  JobRowData & {
    selected: boolean;
    toggle: (jobId: string) => void;
    profileVersionId: string | undefined;
    dateLabel: string;
  }
>): ReactElement {
  return (
    <tr
      role="row"
      className={[styles.linkedRow, job.status === 'stale' ? styles.staleRow : ''].join(' ')}
    >
      <td role="cell" className={styles.selectionCell} data-row-navigation-ignore>
        <input
          type="checkbox"
          {...startupControl}
          checked={selected}
          onChange={() => {
            toggle(job.id);
          }}
          aria-label={`选择职位：${job.title}`}
        />
      </td>
      <JobCells {...job} profileVersionId={profileVersionId} dateLabel={dateLabel} />
    </tr>
  );
});

/** 全选只更新行首复选框。其余单元格按展示字段和画像复用，详情链接仍随查询上下文更新。 */
const JobCells = memo(function JobCells({
  profileVersionId,
  dateLabel,
  ...job
}: Readonly<
  JobRowData & {
    profileVersionId: string | undefined;
    dateLabel: string;
  }
>): ReactElement {
  return (
    <>
      <td role="cell" className={styles.titleCell}>
        <a
          className={styles.jobLink}
          data-truncated-text
          aria-label={job.title}
          href={job.detailUrl}
          draggable={false}
          onClick={(event) => {
            if (selectionClick(event)) event.preventDefault();
          }}
          target="_blank"
          rel="noopener noreferrer"
        >
          {job.title}
          <span data-tooltip-container />
        </a>
        <span className={styles.jobMeta}>
          {job.department ? (
            <span className={styles.department} title={job.department}>
              {job.department}
            </span>
          ) : null}
          <JobStatus status={job.status} />
        </span>
      </td>
      <td role="cell" className={styles.companyCell}>
        <CompanyLogo name={job.companyName} size="small" />
        <TruncatedText value={job.companyName} className={styles.cardText ?? ''} />
      </td>
      <td role="cell" className={styles.locationCell}>
        <TruncatedText
          value={job.location}
          className={['location-truncate', styles.cardText].join(' ')}
        />
      </td>
      <td role="cell" className={styles.scoreCell}>
        <JobScoreLink score={job.score} jobId={job.id} jobTitle={job.title} />
      </td>
      <td role="cell" className={styles.dateCell}>
        <span className={[styles.mobileDateLabel, 'sr-only'].join(' ')}>{dateLabel}：</span>
        {job.date === null ? (
          <span>{job.dateText}</span>
        ) : (
          <time dateTime={job.date}>{job.dateText}</time>
        )}
      </td>
      <td
        role="cell"
        className={styles.actionsCell}
        data-row-navigation-ignore
        onFocus={revealJobAction}
      >
        <a
          className={['button-secondary', styles.applyLink].filter(Boolean).join(' ')}
          href={job.applyUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Icon name="external" />
          投递
        </a>
        <JobScoreAction jobIds={[job.id]} profileVersionId={profileVersionId} />
      </td>
    </>
  );
});
