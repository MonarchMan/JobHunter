'use client';

import type { WebJobListItem, WebJobQuery } from '@jobhunter/matching/contracts/web';
import type { MouseEvent, ReactElement } from 'react';
import { createContext, memo, useCallback, useContext, useState } from 'react';
import { useSearchParams } from 'next/navigation.js';
import { JobScoreAction } from './job-score-action.js';
import { JobStatus } from './job-status.js';
import { Icon } from '../components/ui-icon.js';
import { TruncatedText } from '../components/lists/truncated-text.js';
import { CompanyLogo } from '../components/company-logo.js';
import { NavigationLink } from '../components/layout/navigation-pending.js';
import { DataTable, type TableColumn } from '../components/lists/data-table.js';
import styles from './jobs-table.module.css';
import { scoreBand } from './score-band.js';

const jobDateFormatter = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai' });

/** 只传输表格实际使用的标量，使相同职位跨查询仍能按展示值复用。 */
export type JobRowData = Pick<
  WebJobListItem,
  'id' | 'title' | 'companyName' | 'department' | 'status' | 'score' | 'detailUrl' | 'applyUrl'
> & { location: string; date: string | null };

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
  return (
    <NavigationLink
      className={styles.detailLink}
      href={`/jobs/${encodeURIComponent(jobId)}?${suffix}`}
      data-row-detail-link
      data-score-band={band.key}
      aria-label={`查看职位详情：${jobTitle}`}
      aria-description={band.label}
      title={band.label}
    >
      {score === null ? '无' : `${score.toFixed(1)} 分`}
    </NavigationLink>
  );
}

/** 统一格式化职位记录日期，空值显示为未提供。 */
function JobDate({ value }: Readonly<{ value: string | null }>): ReactElement {
  // 1、没有来源日期时明确展示缺失，不生成虚假的 time 元素。
  if (value === null) return <span>未提供</span>;
  // 2、沿用中文日期格式，固定时区使服务端与浏览器展示一致。
  return <time dateTime={value}>{jobDateFormatter.format(new Date(value))}</time>;
}

/** 表格行与移动记录卡的指针增强；真正的链接仍负责键盘和路由语义。 */
function openLinkedRow(event: MouseEvent<HTMLElement>): void {
  // 1、保留子控件、portal、文本选择及浏览器修饰键操作，不吞掉原有行为。
  const target = event.target;
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    !(target instanceof Element) ||
    !event.currentTarget.contains(target) ||
    target.closest(
      'a, button, input, label, select, textarea, summary, [role="button"], [role="link"], [contenteditable], [data-row-navigation-ignore]',
    ) ||
    event.currentTarget.ownerDocument.getSelection()?.isCollapsed === false
  )
    return;
  // 2、点击同一行的原生链接而非另造导航；其冒泡会被上面的 a 检查终止。
  const row = target.closest('tr');
  if (row?.parentElement === event.currentTarget)
    row.querySelector<HTMLAnchorElement>('a[data-row-detail-link]')?.click();
}

export function JobsTable({
  jobs,
  profileVersionId,
  sort,
  direction,
  pagination,
}: Readonly<{
  jobs: readonly JobRowData[];
  profileVersionId: string | undefined;
  sort: WebJobQuery['sort'];
  direction: 'asc' | 'desc';
  pagination: ReactElement;
}>): ReactElement {
  const dateSort = sort === 'updated_desc' ? 'updated_desc' : 'published_desc';
  const dateLabel = dateSort === 'updated_desc' ? '更新时间' : '发布时间';
  // 首次勾选后才独立布局选择列。清空时保留空集合，避免屏外复选框再次影响正文查找。
  const [selected, setSelected] = useState<ReadonlySet<string>>();
  const search = useSearchParams().toString();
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
          href={job.detailUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          <TruncatedText
            value={job.title}
            className={['job-title-truncate', styles.cardText].join(' ')}
            focusable={false}
          />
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
        <span className={styles.company}>
          <CompanyLogo name={job.companyName} size="small" />
          <TruncatedText value={job.companyName} className={styles.cardText ?? ''} />
        </span>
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
        <JobDate value={job.date} />
      </td>
      <td role="cell" className={styles.actionsCell}>
        <div className={styles.rowActions} data-row-navigation-ignore>
          <a
            className={['button-secondary', styles.applyLink].filter(Boolean).join(' ')}
            href={job.applyUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="external" />
            官网投递
          </a>
          <JobScoreAction jobIds={[job.id]} profileVersionId={profileVersionId} />
        </div>
      </td>
    </>
  );
});
