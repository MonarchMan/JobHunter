import { utcInstant } from '@jobhunter/common/domain';
import { expect, it } from 'vitest';
import {
  ApplicationProgressQueryService,
  type ApplicationProgressRecord,
} from '@jobhunter/recruitment/applications/application-progress-service';
import { WebApplicationProgressService } from '@jobhunter/recruitment/applications/web-application-progress-service';
import type { RecruitmentScheduleFact } from '@jobhunter/recruitment/domain';
import {
  CalendarQueryService,
  calendarSourceEventSchema,
  type CalendarSourceEvent,
  type CalendarSourceEventType,
} from '@jobhunter/recruitment/calendar/calendar-query-service';
import { WebCalendarQueryService } from '@jobhunter/recruitment/calendar/web-calendar-query-service';

/** 创建通过 Repository 边界校验的测试事件。 */
function calendarEvent(input: {
  readonly id: string;
  readonly sequenceNo?: number;
  readonly receivedAt?: string;
  readonly eventType?: CalendarSourceEventType;
  readonly schedule: RecruitmentScheduleFact;
}): CalendarSourceEvent {
  return calendarSourceEventSchema.parse({
    id: input.id,
    applicationId: 'application-1',
    sequenceNo: input.sequenceNo ?? 1,
    companyName: '示例公司',
    roleTitle: '后端工程师',
    eventType: input.eventType ?? 'interview_invited',
    effectiveAt: Date.parse('2026-10-15T00:00:00.000Z'),
    receivedAt: Date.parse(input.receivedAt ?? '2026-10-15T00:00:00.000Z'),
    schedule: input.schedule,
    location: null,
    meetingUrl: null,
    actionUrl: null,
  });
}

/** 构造包含精确开始时间的面试安排。 */
function exactSchedule(iso: string, stageLabel: string | null): RecruitmentScheduleFact {
  return {
    ...emptySchedule('interview', stageLabel),
    scheduledStartAt: utcInstant(Date.parse(iso)),
    timePrecision: 'exact_time',
    timezoneSource: 'explicit',
    timezoneText: '测试时区',
  };
}

/** 构造不带时间的完整日程结构，调用方只覆盖测试相关字段。 */
function emptySchedule(
  activityType: RecruitmentScheduleFact['activityType'],
  stageLabel: string | null,
): RecruitmentScheduleFact {
  return {
    activityType,
    scheduledStartAt: null,
    scheduledEndAt: null,
    deadlineAt: null,
    scheduledStartLocalDate: null,
    scheduledEndLocalDate: null,
    deadlineLocalDate: null,
    previousScheduledStartAt: null,
    previousScheduledStartLocalDate: null,
    timePrecision: 'unknown',
    timezoneSource: 'unknown',
    timezoneText: null,
    stageLabel,
  };
}

/** 通过一条申请的事件流验证原始查询与 Web 投影。 */
function calendar(...events: CalendarSourceEvent[]): CalendarQueryService {
  return new CalendarQueryService({ listScheduleEvents: () => events });
}
const first = '2026-10-20T02:00:00.000Z';
const postponed = '2026-10-21T03:00:00.000Z';
const previousScheduledStartAt = utcInstant(Date.parse(first));
const invitation = calendarEvent({
  id: 'invite',
  sequenceNo: 3,
  receivedAt: '2026-10-10',
  schedule: exactSchedule(first, '一面'),
});
const october = { dateFrom: '2026-10-01', dateTo: '2026-10-31', timezone: 'Asia/Shanghai' };

it('Web 区分过期笔试、已结束的面试和未来邀请，日期截止不补午夜', () => {
  const exam = calendarEvent({
    id: 'exam',
    eventType: 'assessment_invited',
    schedule: {
      ...emptySchedule('written_exam', '笔试'),
      deadlineLocalDate: '2026-10-15',
      timePrecision: 'date_only',
      timezoneSource: 'not_applicable',
    },
  });
  const past = calendarEvent({
    id: 'past',
    sequenceNo: 2,
    schedule: exactSchedule('2026-10-15T02:00:00Z', '初面'),
  });
  const service = new WebCalendarQueryService(calendar(invitation, past, exam), () =>
    Date.parse('2026-10-19'),
  );
  const { items } = service.list(october);
  expect(items).toHaveLength(3);
  expect(items.find((i) => i.id === 'invite')).toMatchObject({
    sourceEventId: 'invite',
    activityType: 'interview',
    timingStatus: 'upcoming',
    stageLabel: '一面',
    scheduledStartAt: first,
  });
  expect(
    items
      .filter((i) => i.timingStatus === 'completed')
      .map((i) => i.id)
      .sort(),
  ).toEqual(['exam', 'past']);
  expect(service.list({ ...october, dateFrom: '2026-10-16' }).items.map((i) => i.id)).toEqual([
    'invite',
  ]);
});
it('按收件时间重放改期与提醒，只替换目标轮次并沿用邀请 ID', () => {
  const other = calendarEvent({
    id: 'second',
    // 收到改期邮件时两轮邀请都已存在，必须按原面试时间定位。
    receivedAt: '2026-10-10',
    sequenceNo: 4,
    schedule: exactSchedule('2026-10-22T02:00:00Z', '二面'),
  });
  const moved = calendarEvent({
    id: 'moved',
    receivedAt: '2026-10-11',
    eventType: 'interview_rescheduled',
    schedule: { ...exactSchedule(postponed, '一面'), previousScheduledStartAt },
  });
  const reminder = calendarEvent({
    id: 'reminder',
    sequenceNo: 2,
    receivedAt: '2026-10-12',
    schedule: {
      ...exactSchedule(postponed, null),
      scheduledEndAt: utcInstant(Date.parse('2026-10-21T04:00:00Z')),
      timePrecision: 'time_range',
    },
  });
  for (const extra of [[], [reminder]]) {
    const service = calendar(other, moved, ...extra, invitation);
    expect(service.list({ ...october, dateTo: '2026-10-20' })).toEqual([]);
    expect(service.list(october)).toMatchObject([
      { id: 'invite', sourceEventId: extra.length ? 'reminder' : 'moved' },
      { id: 'second', sourceEventId: 'second' },
    ]);
  }
});
it('取消面试后不再显示原邀请', () => {
  const cancelled = calendarEvent({
    id: 'cancel',
    sequenceNo: 4,
    eventType: 'interview_cancelled',
    schedule: { ...emptySchedule('interview', '一面'), previousScheduledStartAt },
  });
  expect(calendar(invitation, cancelled).list(october)).toEqual([]);
});
it('按纽约夏令时的本地午夜切分日期', () => {
  const events = ['03:59', '04:00'].map((time, i) =>
    calendarEvent({
      id: time,
      sequenceNo: i + 1,
      schedule: exactSchedule('2026-03-09T' + time + ':00Z', null),
    }),
  );
  expect(
    calendar(...events).list({
      dateFrom: '2026-03-08',
      dateTo: '2026-03-08',
      timezone: 'America/New_York',
    }),
  ).toMatchObject([{ id: '03:59' }]);
});

const schedule = (
  start: number,
  label: string,
): ApplicationProgressRecord['events'][number]['schedule'] => ({
  ...exactSchedule(new Date(start).toISOString(), label),
  scheduledEndAt: utcInstant(start + 45 * 60_000),
  timePrecision: 'time_range',
});

function record(
  id: string,
  roleTitle: string,
  events: ApplicationProgressRecord['events'],
): ApplicationProgressRecord {
  return {
    id,
    companyId: 'company-1',
    jobId: null,
    companyName: '示例科技',
    roleTitle,
    status: 'interview',
    statusEffectiveAt: events.at(-1)?.effectiveAt ?? null,
    updatedAt: events.at(-1)?.receivedAt ?? 0,
    events,
  };
}

function event(
  id: string,
  eventType: ApplicationProgressRecord['events'][number]['eventType'],
  effectiveAt: number,
  scheduleValue: ApplicationProgressRecord['events'][number]['schedule'] = null,
): ApplicationProgressRecord['events'][number] {
  return {
    id,
    eventType,
    effectiveAt,
    receivedAt: effectiveAt + 1,
    confidence: 0.95,
    schedule: scheduleValue,
    stageLabel: scheduleValue?.stageLabel ?? null,
    location: null,
    meetingUrl: null,
    actionUrl: null,
    sourceUrl: null,
  };
}

it('同公司独立展示各申请，职位链接只使用已关联的 ID', () => {
  const jobId = '018f0000-0000-7000-8000-000000000401';
  const acknowledged = event('e-1', 'application_acknowledged', 1);
  const records = [
    { ...record('linked', '后端工程师', [acknowledged]), jobId },
    record('unlinked', '后端工程师', [event('e-2', 'application_acknowledged', 2)]),
    record('other', '数据工程师', [event('e-3', 'assessment_invited', 3)]),
  ];
  const service = new ApplicationProgressQueryService(
    { listApplicationProgress: () => records },
    { now: () => 10 },
  );
  expect(service.list()).toMatchObject([{ companyName: '示例科技', totalApplications: 3 }]);
  const apps = new WebApplicationProgressService(service).list().companies[0]?.applications ?? [];
  expect(apps.map((item) => item.roleTitle)).toEqual(['数据工程师', '后端工程师', '后端工程师']);
  expect(apps.find((item) => item.id === 'linked')?.jobId).toBe(jobId);
  expect(apps.find((item) => item.id === 'unlinked')?.jobId).toBeUndefined();
});

it('按时间区分已完成与待参加的面试轮次', () => {
  const application = record('app-1', '后端工程师', [
    event('e-1', 'interview_invited', 1, schedule(2, '一面')),
    event('e-2', 'interview_invited', 3, schedule(20_000_000, '二面')),
  ]);
  const service = new ApplicationProgressQueryService(
    { listApplicationProgress: () => [application] },
    { now: () => 3_000_000 },
  );
  expect(service.list()[0]?.applications[0]?.rounds).toMatchObject([
    { label: '一面', status: 'completed' },
    { label: '二面', status: 'upcoming' },
  ]);
});
