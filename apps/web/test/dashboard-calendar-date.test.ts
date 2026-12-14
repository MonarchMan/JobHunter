import { expect, it } from 'vitest';
import type { WebCalendarItem } from '@jobhunter/recruitment/contracts/web';
import {
  calendarGrid,
  indexCalendarItems,
  sortCalendarItems,
} from '../app/_dashboard/dashboard-calendar-date.js';

it('按本地日期分组日程，精确时间跨日，日期范围包含两个端点且不越出网格', () => {
  const grid = calendarGrid('2026-11-01');
  const local: WebCalendarItem = {
    id: 'local',
    applicationId: 'a',
    sourceEventId: 'event',
    companyName: '公司',
    roleTitle: '研发',
    activityType: 'interview',
    timingStatus: 'upcoming',
    stageLabel: null,
    scheduledStartAt: null,
    scheduledEndAt: null,
    deadlineAt: null,
    scheduledStartLocalDate: '2026-10-01',
    scheduledEndLocalDate: '2026-11-02',
    deadlineLocalDate: null,
    timePrecision: 'date_range',
    timezoneSource: 'unknown',
    timezoneText: null,
    location: null,
    meetingUrl: null,
    actionUrl: null,
    receivedAt: '2026-10-01T00:00:00Z',
  };
  const timed = {
    ...local,
    id: 'timed',
    scheduledStartAt: '2026-11-01T16:00:00Z',
    scheduledEndAt: '2026-11-02T16:00:00Z',
    timePrecision: 'time_range',
  } as const;
  const items = [timed, local];
  const days = indexCalendarItems(items, grid, 'Asia/Shanghai');
  expect(days.size).toBe(42);
  expect(days.get(grid.dateFrom)).toEqual([local]);
  expect(days.get('2026-11-01')).toEqual([local]);
  expect(days.get('2026-11-02')).toEqual(items);
  expect(days.get('2026-11-03')).toEqual([timed]);
  expect(days.get('2026-11-04')).toEqual([]);
  expect(sortCalendarItems(items, 'Asia/Shanghai')).toEqual([local, timed]);
  expect(indexCalendarItems(items, grid, 'UTC').get('2026-11-03')).toEqual([]);
});
