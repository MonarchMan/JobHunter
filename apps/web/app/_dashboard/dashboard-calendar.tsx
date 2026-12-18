'use client';

import { useQuery } from '@tanstack/react-query';
import { readPage } from '../../src/client/query-client.js';
import { usePageSnapshot } from '../../src/client/use-page-snapshot.js';
import type { WebCalendarItem } from '@jobhunter/recruitment/contracts/web';
import type { ReactElement } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { startupControl, startupTrigger } from '../../src/client/startup-clicks.js';
import { Icon } from '../components/ui-icon.js';
import { ContextLink } from '../components/layout/context-navigation.js';
import { useSearchParams } from 'next/navigation.js';
import {
  addMonths,
  addDays,
  calendarGrid,
  calendarItemDateRange,
  indexCalendarItems,
  calendarWeekdays,
  monthStart,
  sortCalendarItems,
} from './dashboard-calendar-date.js';
import styles from './dashboard-calendar.module.css';

type ActivityFilter = 'all' | WebCalendarItem['activityType'];

const activityLabels: Readonly<Record<WebCalendarItem['activityType'], string>> = {
  interview: '面试',
  written_exam: '笔试',
  assessment: '测评',
};

const activityFilters: readonly ActivityFilter[] = [
  'all',
  'interview',
  'written_exam',
  'assessment',
];

const timingStatusLabels: Readonly<Record<WebCalendarItem['timingStatus'], string>> = {
  upcoming: '待进行',
  completed: '已完成',
};

/** 工作台日历首屏数据。 */
export interface DashboardCalendarProps {
  readonly at: number;
  readonly initialItems: readonly WebCalendarItem[];
  readonly initialMonth: string;
  readonly today: string;
  readonly timezone: string;
}

/** 工作台日程缩略卡片及弹窗式完整月历。 */
export function DashboardCalendar({
  initialItems,
  at,
  initialMonth,
  today,
  timezone,
}: DashboardCalendarProps): ReactElement {
  const search = useSearchParams();
  const savedDate = search.get('calendarDate');
  const savedMonth = search.get('calendarMonth');
  const validDate = (value: string | null): value is string =>
    Boolean(value && /^\d{4}-\d{2}-\d{2}$/u.test(value) && Number.isFinite(Date.parse(value)));
  const [open, setOpen] = useState(search.get('calendarOpen') === '1');
  const [visibleMonth, setVisibleMonth] = useState(
    monthStart(validDate(savedMonth) ? savedMonth : initialMonth),
  );
  const [selectedDate, setSelectedDate] = useState(validDate(savedDate) ? savedDate : today);
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>(
    activityFilters.find((value) => value === search.get('calendarActivity')) ?? 'all',
  );
  // 迷你日历覆盖未来九十天。弹窗只订阅当前月，翻月后不累积历次响应。
  const firstRange = new URLSearchParams({
    dateFrom: calendarGrid(initialMonth).dateFrom,
    dateTo: addDays(today, 90),
    timezone,
  }).toString();
  const initial = useMemo(() => ({ items: initialItems }), [initialItems]);
  const overview = usePageSnapshot(
    'calendar',
    firstRange,
    '/api/calendar?' + firstRange,
    initial,
    at,
  );
  const items = overview.data?.items ?? initialItems;
  const month = calendarGrid(visibleMonth);
  const query = new URLSearchParams({
    dateFrom: month.dateFrom,
    dateTo: month.dateTo,
    timezone,
  }).toString();
  const separate = open && visibleMonth !== initialMonth;
  const calendar = useQuery({
    queryKey: ['calendar', query],
    enabled: separate,
    queryFn: async ({ signal }) => {
      const [raw, { webCalendarRangeSchema }] = await Promise.all([
        readPage<unknown>('/api/calendar?' + query, signal),
        import('@jobhunter/recruitment/contracts/web'),
      ]);
      return webCalendarRangeSchema.parse(raw);
    },
  });
  const triggerReference = useRef<HTMLButtonElement>(null);

  const miniGrid = useMemo(() => calendarGrid(initialMonth), [initialMonth]);
  const miniDays = useMemo(
    () => indexCalendarItems(items, miniGrid, timezone),
    [items, miniGrid, timezone],
  );
  const upcomingItems = useMemo(
    () =>
      sortCalendarItems(
        items.filter((item) => {
          const range = calendarItemDateRange(item, timezone);
          return range !== null && range.end >= today;
        }),
        timezone,
      ).slice(0, 5),
    [items, timezone, today],
  );

  /** 打开详情并把焦点日期定位到用户选择的日期。 */
  function openCalendar(date = today): void {
    setVisibleMonth(monthStart(date));
    setSelectedDate(date);
    setOpen(true);
  }

  return (
    <section className={styles.container} aria-labelledby="dashboard-calendar-title">
      <header className={styles.summaryHeader}>
        <div>
          <div className={styles.titleLine}>
            <span className={styles.titleIcon} aria-hidden="true">
              <Icon name="calendar" size={18} />
            </span>
            <h2 id="dashboard-calendar-title">日程</h2>
          </div>
          <p>面试、笔试和测评安排</p>
        </div>
        <button
          {...startupTrigger(triggerReference)}
          type="button"
          className={styles.expandButton}
          aria-label="展开招聘日程"
          onClick={() => {
            openCalendar();
          }}
        >
          <Icon name="expand" size={18} />
        </button>
      </header>

      <div className={styles.summaryBody}>
        <div className={styles.miniCalendar}>
          <strong>{formatMonth(initialMonth)}</strong>
          <CalendarWeekHeader compact />
          <div className={styles.miniGrid}>
            {miniGrid.dates.map((date, index) => {
              const dayItems = miniDays.get(date) ?? [];
              const inMonth = date.startsWith(initialMonth.slice(0, 7));
              return (
                <button
                  key={date}
                  {...startupControl}
                  type="button"
                  className={[
                    styles.miniDay,
                    inMonth ? undefined : styles.outsideMonth,
                    date === today ? styles.today : undefined,
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  aria-label={formatDateLabel(date, index, dayItems.length)}
                  onClick={() => {
                    openCalendar(date);
                  }}
                >
                  <span>{String(Number(date.slice(8, 10)))}</span>
                  {dayItems.length > 0 ? (
                    <span className={styles.dots} aria-hidden="true">
                      {dayItems.slice(0, 3).map((item) => (
                        <i key={item.id} className={activityClass(item.activityType)} />
                      ))}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className={styles.upcoming}>
          <div className={styles.upcomingHeading}>
            <strong>接下来</strong>
            <span>
              {upcomingItems.length > 0 ? `${String(upcomingItems.length)} 项` : '暂无安排'}
            </span>
          </div>
          {upcomingItems.length > 0 ? (
            <ol className={styles.upcomingList}>
              {upcomingItems.map((item) => (
                <li key={item.id}>
                  <button
                    {...startupControl}
                    type="button"
                    onClick={() => {
                      openCalendar(calendarItemDateRange(item, timezone)?.start ?? today);
                    }}
                  >
                    <span
                      className={[styles.activityMark, activityClass(item.activityType)].join(' ')}
                    />
                    <span className={styles.upcomingContent}>
                      <strong>{item.stageLabel ?? activityLabels[item.activityType]}</strong>
                      <span>
                        {item.companyName} · {item.roleTitle}
                      </span>
                    </span>
                    <time>{formatCalendarTime(item, timezone)}</time>
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <button
              type="button"
              className={styles.emptyState}
              onClick={() => {
                openCalendar();
              }}
            >
              <Icon name="calendar" size={24} />
              <span>
                <strong>近期暂无日程</strong>
                <small>新的面试或测评邀请会显示在这里</small>
              </span>
            </button>
          )}
        </div>
      </div>

      {open ? (
        <CalendarDialog
          items={separate ? (calendar.data?.items ?? []) : items}
          visibleMonth={visibleMonth}
          selectedDate={selectedDate}
          today={today}
          timezone={timezone}
          activityFilter={activityFilter}
          loading={separate && calendar.isLoading}
          loadFailed={separate ? calendar.isError : overview.isError}
          returnFocusTo={triggerReference.current}
          onActivityFilterChange={setActivityFilter}
          onDateChange={setSelectedDate}
          onMonthChange={(month) => {
            setVisibleMonth(month);
            setSelectedDate(month);
          }}
          onRetry={() => {
            void (separate ? calendar.refetch() : overview.refetch());
          }}
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </section>
  );
}

/** 招聘日程详情弹窗，桌面使用双栏月历，窄屏切换为纵向布局。 */
function CalendarDialog({
  items,
  visibleMonth,
  selectedDate,
  today,
  timezone,
  activityFilter,
  loading,
  loadFailed,
  returnFocusTo,
  onActivityFilterChange,
  onDateChange,
  onMonthChange,
  onRetry,
  onClose,
}: Readonly<{
  items: readonly WebCalendarItem[];
  visibleMonth: string;
  selectedDate: string;
  today: string;
  timezone: string;
  activityFilter: ActivityFilter;
  loading: boolean;
  loadFailed: boolean;
  returnFocusTo: HTMLButtonElement | null;
  onActivityFilterChange: (filter: ActivityFilter) => void;
  onDateChange: (date: string) => void;
  onMonthChange: (month: string) => void;
  onRetry: () => void;
  onClose: () => void;
}>): ReactElement {
  const dialogReference = useRef<HTMLDialogElement>(null);
  const grid = useMemo(() => calendarGrid(visibleMonth), [visibleMonth]);
  const filteredItems = useMemo(
    () =>
      activityFilter === 'all'
        ? items
        : items.filter((item) => item.activityType === activityFilter),
    [activityFilter, items],
  );
  const days = useMemo(
    () => indexCalendarItems(filteredItems, grid, timezone),
    [filteredItems, grid, timezone],
  );
  const selectedItems = useMemo(
    () => sortCalendarItems(days.get(selectedDate) ?? [], timezone),
    [days, selectedDate, timezone],
  );

  useEffect(() => {
    const dialog = dialogReference.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      returnFocusTo?.focus();
    };
  }, [returnFocusTo]);

  return (
    <dialog
      ref={dialogReference}
      className={styles.dialog}
      aria-labelledby="calendar-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <header className={styles.dialogHeader}>
        <div>
          <span>工作台日程</span>
          <h2 id="calendar-dialog-title">招聘日程</h2>
        </div>
        <button type="button" aria-label="关闭招聘日程" onClick={onClose}>
          <Icon name="close" size={20} />
        </button>
      </header>

      <div className={styles.dialogToolbar}>
        <div className={styles.monthNavigation}>
          <button
            type="button"
            aria-label="上个月"
            onClick={() => {
              onMonthChange(addMonths(visibleMonth, -1));
            }}
          >
            <Icon name="chevronLeft" size={18} />
          </button>
          <strong>{formatMonth(visibleMonth)}</strong>
          <button
            type="button"
            aria-label="下个月"
            onClick={() => {
              onMonthChange(addMonths(visibleMonth, 1));
            }}
          >
            <Icon name="chevronRight" size={18} />
          </button>
          <button
            type="button"
            className={styles.todayButton}
            onClick={() => {
              onMonthChange(monthStart(today));
              onDateChange(today);
            }}
          >
            今天
          </button>
        </div>
        <div className={styles.filters} aria-label="日程类型筛选">
          {activityFilters.map((filter) => (
            <button
              key={filter}
              type="button"
              aria-pressed={activityFilter === filter}
              onClick={() => {
                onActivityFilterChange(filter);
              }}
            >
              {filter === 'all' ? '全部' : activityLabels[filter]}
            </button>
          ))}
        </div>
      </div>

      {loadFailed ? (
        <div className={styles.loadError} role="alert">
          <span>这个月份加载失败。</span>
          <button type="button" onClick={onRetry}>
            重试
          </button>
        </div>
      ) : null}

      <div className={styles.dialogBody} aria-busy={loading}>
        <div className={styles.fullCalendar}>
          <CalendarWeekHeader />
          <div className={styles.fullGrid}>
            {grid.dates.map((date, index) => {
              const dayItems = days.get(date) ?? [];
              const inMonth = date.startsWith(visibleMonth.slice(0, 7));
              return (
                <button
                  key={date}
                  type="button"
                  className={[
                    styles.fullDay,
                    inMonth ? undefined : styles.outsideMonth,
                    date === today ? styles.today : undefined,
                    date === selectedDate ? styles.selectedDay : undefined,
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  aria-label={formatDateLabel(date, index, dayItems.length)}
                  aria-pressed={date === selectedDate}
                  onClick={() => {
                    if (!inMonth) onMonthChange(monthStart(date));
                    onDateChange(date);
                  }}
                >
                  <span className={styles.dayNumber}>{String(Number(date.slice(8, 10)))}</span>
                  <span className={styles.dayEvents} aria-hidden="true">
                    {dayItems.slice(0, 2).map((item) => (
                      <i
                        key={item.id}
                        className={[
                          activityClass(item.activityType),
                          timingStatusClass(item.timingStatus),
                        ].join(' ')}
                      >
                        {item.stageLabel ?? activityLabels[item.activityType]}
                      </i>
                    ))}
                    {dayItems.length > 2 ? <small>+{String(dayItems.length - 2)}</small> : null}
                  </span>
                </button>
              );
            })}
          </div>
          {loading ? <div className={styles.loading}>正在加载月份数据…</div> : null}
        </div>

        <aside className={styles.agenda} aria-labelledby="selected-date-title">
          <header>
            <span>{formatWeekday(selectedDate)}</span>
            <h3 id="selected-date-title">{formatSelectedDate(selectedDate)}</h3>
          </header>
          {selectedItems.length > 0 ? (
            <ol className={styles.agendaList}>
              {selectedItems.map((item) => (
                <li
                  key={item.id}
                  className={[
                    activityClass(item.activityType),
                    timingStatusClass(item.timingStatus),
                  ].join(' ')}
                >
                  <div className={styles.agendaTitle}>
                    <span>{activityLabels[item.activityType]}</span>
                    <span
                      className={[styles.timingStatus, timingStatusClass(item.timingStatus)].join(
                        ' ',
                      )}
                      title="根据日程时间判断，不代表已实际参加或提交"
                    >
                      {timingStatusLabels[item.timingStatus]}
                    </span>
                    <time>{formatCalendarTime(item, timezone)}</time>
                  </div>
                  <h4>
                    {item.stageLabel ?? `${item.companyName}${activityLabels[item.activityType]}`}
                  </h4>
                  <p>
                    {item.companyName} · {item.roleTitle}
                  </p>
                  {item.location ? <p className={styles.location}>地点：{item.location}</p> : null}
                  <div className={styles.agendaActions}>
                    <ContextLink
                      href={`/my?${new URLSearchParams({ tab: 'applications', application: item.applicationId })}#application-${encodeURIComponent(item.applicationId)}`}
                      originParams={{
                        calendarOpen: '1',
                        calendarMonth: visibleMonth,
                        calendarDate: selectedDate,
                        calendarActivity: activityFilter,
                      }}
                    >
                      查看应聘进展
                    </ContextLink>
                    {item.meetingUrl ? (
                      <a href={item.meetingUrl} target="_blank" rel="noreferrer">
                        进入会议 <Icon name="external" size={14} />
                      </a>
                    ) : null}
                    {item.actionUrl && item.actionUrl !== item.meetingUrl ? (
                      <a href={item.actionUrl} target="_blank" rel="noreferrer">
                        打开链接 <Icon name="external" size={14} />
                      </a>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <div className={styles.emptyAgenda}>
              <Icon name="calendar" size={28} />
              <strong>当天没有安排</strong>
              <p>选择带有日程标记的日期查看详情。</p>
            </div>
          )}
        </aside>
      </div>
    </dialog>
  );
}

/** 月历星期标题。 */
function CalendarWeekHeader({ compact = false }: Readonly<{ compact?: boolean }>): ReactElement {
  return (
    <div className={compact ? styles.miniWeekdays : styles.weekdays} aria-hidden="true">
      {calendarWeekdays.map((weekday) => (
        <span key={weekday}>{weekday}</span>
      ))}
    </div>
  );
}

function activityClass(activityType: WebCalendarItem['activityType']): string {
  return styles[activityType] ?? '';
}

/** 返回派生时间状态样式，历史安排在月历和详情中保持一致反馈。 */
function timingStatusClass(status: WebCalendarItem['timingStatus']): string {
  return styles[`timing_${status}`] ?? '';
}

function formatMonth(value: string): string {
  const [year, month] = value.split('-').map(Number);
  return `${String(year)} 年 ${String(month)} 月`;
}

/** 月历从周一开始，直接按所在列生成星期，避免逐格解析日期。 */
function formatDateLabel(value: string, index: number, count: number): string {
  return `${formatSelectedDate(value)}${formatWeekday(value, index)}，${String(count)} 项日程`;
}

/** 非网格日期按 UTC 获取星期，再从周日起始转换为周一起始。 */
function formatWeekday(value: string, index = new Date(value).getUTCDay() + 6): string {
  return `星期${calendarWeekdays[index % calendarWeekdays.length] ?? ''}`;
}

/** 仅日期事实已有固定的 YYYY-MM-DD 形式，直接读取月日，避免宿主时区改变日期。 */
function formatSelectedDate(value: string): string {
  return `${String(Number(value.slice(5, 7)))}月${String(Number(value.slice(8, 10)))}日`;
}

/** 根据精确时间、截止时间或仅日期事实生成人类可读时间。 */
function formatCalendarTime(item: WebCalendarItem, timezone: string): string {
  if (item.scheduledStartAt !== null) {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: timezone,
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(item.scheduledStartAt));
  }
  if (item.deadlineAt !== null) {
    return `截止 ${new Intl.DateTimeFormat('zh-CN', {
      timeZone: timezone,
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(item.deadlineAt))}`;
  }
  const range = calendarItemDateRange(item, timezone);
  if (range === null) return '时间待定';
  return range.start === range.end
    ? formatSelectedDate(range.start)
    : `${formatSelectedDate(range.start)}—${formatSelectedDate(range.end)}`;
}
