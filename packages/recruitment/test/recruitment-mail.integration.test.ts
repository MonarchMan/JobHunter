import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { utcInstant, SystemIdGenerator } from '@jobhunter/common/domain';
import { expect, it, onTestFinished } from 'vitest';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { SqliteRecruitmentMailRepository } from '@jobhunter/recruitment/persistence/sqlite-recruitment-mail-repository';
import { z } from 'zod';
import { HandlerRegistry, ScheduleService } from '@jobhunter/common/tasks';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import type { MailboxConfig } from '@jobhunter/recruitment/mail-contracts';
import { reconcileMailboxSchedules } from '../src/mail/application/mailbox-schedules.js';

/** 用实际建表和回读验证邮件持久化，调度测试共享初始化。 */
async function mailDatabase(): Promise<ReturnType<typeof openSqliteDatabase>['client']> {
  const root = await createTemporaryDataRoot('jobhunter-mail-');
  const handle = openSqliteDatabase({ dataRoot: root.path });
  onTestFinished(async () => {
    handle.close();
    await root.cleanup();
  });
  return handle.client;
}

it('按邮箱去重消息并回读日程字段', async () => {
  const client = await mailDatabase();
  const repository = new SqliteRecruitmentMailRepository(client);
  const first = {
    id: 'mail-1',
    mailboxKey: 'personal',
    providerKey: 'imap',
    externalMessageKey: 'INBOX:1:2',
    folderId: 'INBOX',
    threadKeyHash: null,
    sourceUrl: null,
    receivedAt: 100,
    contentVersion: '1:2',
    contentHash: null,
    processingStatus: 'discovered',
    lastClassifierKind: null,
    lastClassifierVersion: null,
    lastSeenAt: 100,
    createdAt: 100,
    updatedAt: 100,
  } as const;
  repository.upsertMessageRef(first);
  repository.updateMessageStatus('mail-1', 'accepted', 'agent', 'policy', 'a'.repeat(64), 101);
  repository.upsertMessageRef({ ...first, lastSeenAt: 150, updatedAt: 150 });
  expect(repository.findProcessingMessageRef('mail-1')?.processingStatus).toBe('accepted');
  expect(repository.listPendingReferences('personal', '', 'policy')).toEqual([]);

  repository.upsertMessageRef({
    ...first,
    contentVersion: '1:3',
    lastSeenAt: 200,
    updatedAt: 200,
  });
  expect(repository.findMessageRef('mail-1')?.contentVersion).toBe('1:3');
  expect(repository.findProcessingMessageRef('mail-1')).toMatchObject({
    processingStatus: 'discovered',
    lastClassifierVersion: null,
  });
  expect(repository.listPendingReferences('personal', '', 'policy').map((ref) => ref.id)).toEqual([
    'mail-1',
  ]);
  repository.updateMessageStatus('mail-1', 'failed', 'agent', 'policy', null, 201);
  expect(repository.listPendingReferences('personal', '', 'policy')).toHaveLength(1);
  expect(repository.listPendingReferences('personal', 'mail-1', 'policy')).toEqual([]);

  expect(client.prepare('SELECT count(*) AS count FROM mail_message_refs').get()).toEqual({
    count: 1,
  });
  expect(
    repository.appendAcceptedApplicationEvent({
      applicationId: 'application-1',
      companyName: '示例公司',
      roleTitle: '后端工程师',
      mailMessageRefId: 'mail-1',
      sourceContentHash: 'a'.repeat(64),
      sourceEventNo: 1,
      acceptanceKind: 'automatic',
      classifierKind: 'rules',
      classifierVersion: 'rules-v1',
      eventType: 'interview_invited',
      effectiveAt: 300,
      receivedAt: 100,
      confidence: 0.9,
      schedule: {
        activityType: 'interview',
        scheduledStartAt: utcInstant(1_800_000_000_000),
        scheduledEndAt: null,
        deadlineAt: null,
        scheduledStartLocalDate: null,
        scheduledEndLocalDate: null,
        deadlineLocalDate: null,
        previousScheduledStartAt: null,
        previousScheduledStartLocalDate: null,
        timePrecision: 'exact_time',
        timezoneSource: 'explicit',
        timezoneText: 'Asia/Shanghai',
        stageLabel: '一面',
      },
      location: '线上',
      meetingUrl: 'https://example.com/meeting',
      actionUrl: 'https://example.com/confirm',
      payloadJson: '{"schedule":{"activityType":"interview"}}',
      eventId: 'event-1',
      now: 300,
    }),
  ).toBe(true);
  expect(
    repository.appendAcceptedApplicationEvent({
      applicationId: 'application-1',
      companyName: '示例公司',
      roleTitle: '后端工程师',
      mailMessageRefId: 'mail-1',
      sourceContentHash: 'a'.repeat(64),
      sourceEventNo: 1,
      acceptanceKind: 'automatic',
      classifierKind: 'rules',
      classifierVersion: 'rules-v2',
      eventType: 'interview_invited',
      effectiveAt: 300,
      receivedAt: 100,
      confidence: 0.9,
      payloadJson: '{}',
      eventId: 'event-duplicate',
      now: 301,
    }),
  ).toBe(false);
  expect(
    client.prepare('SELECT status FROM job_applications WHERE id = ?').get('application-1'),
  ).toEqual({ status: 'interview' });
  const [scheduleEvent] = repository.listScheduleEvents();
  expect(scheduleEvent).toBeDefined();
  expect(scheduleEvent?.id).toBe('event-1');
  expect(scheduleEvent?.companyName).toBe('示例公司');
  expect(scheduleEvent?.roleTitle).toBe('后端工程师');
  expect(scheduleEvent?.location).toBe('线上');
  expect(scheduleEvent?.meetingUrl).toBe('https://example.com/meeting');
  expect(scheduleEvent?.actionUrl).toBe('https://example.com/confirm');
  expect(scheduleEvent?.schedule.activityType).toBe('interview');
  expect(scheduleEvent?.schedule.scheduledStartAt).toBe(1_800_000_000_000);
  expect(scheduleEvent?.schedule.stageLabel).toBe('一面');
});

it('reconciles live mailbox changes before publishing due occurrences', async () => {
  const client = await mailDatabase();
  const ids = new SystemIdGenerator();
  let now = utcInstant(Date.parse('2026-11-10T00:00:00Z'));
  const queue = new SqliteTaskRepository(client);
  const registry = new HandlerRegistry();
  registry.register({
    taskType: 'mailbox.sync@v1',
    payloadSchema: z.object({ mailboxKey: z.string() }),
    outputSchema: z.void(),
    defaultMaxAttempts: 4,
    leaseDurationMs: 1000,
    execute: () => Promise.resolve(),
  });
  const schedules = new ScheduleService({ queue, ids, clock: { now: () => now } }, registry);
  const mailbox: MailboxConfig = {
    mailboxKey: 'first',
    providerKey: 'imap',
    maskedAddress: 't***@example.test',
    credentialRef: 'synthetic',
    folders: ['INBOX'],
    initialLookbackDays: 30,
    enabled: true,
  };
  let configs: readonly MailboxConfig[] = [mailbox];
  const dispose = schedules.registerReconciler(() => {
    reconcileMailboxSchedules({ configs, schedules, createId: () => ids.generate() });
  });
  expect(schedules.enqueueDue()).toEqual([]);
  const first = schedules.list('mailbox.sync:')[0];
  if (!first) throw new Error('Missing schedule');
  expect(first.cronExpression).toBe('0 3 * * *');
  configs = [{ ...mailbox, syncFrequency: 'weekly', syncTime: '04:30' }];
  schedules.enqueueDue();
  expect(schedules.list('mailbox.sync:')[0]).toMatchObject({
    id: first.id,
    cronExpression: '30 4 * * 1',
  });
  // 旧配置默认周一。改到周日时要保留 0，并且另一邮箱能独立选择周六。
  const weekly = { ...mailbox, syncFrequency: 'weekly' as const, syncTime: '04:30' };
  configs = [
    { ...weekly, syncWeekday: 0 },
    { ...weekly, mailboxKey: 'second', syncWeekday: 6 },
  ];
  schedules.enqueueDue();
  const plans = schedules.list('mailbox.sync:');
  expect(plans.find((plan) => plan.id === first.id)).toMatchObject({
    cronExpression: '30 4 * * 0',
    nextRunAt: Date.parse('2026-11-14T20:30:00Z'),
  });
  expect(plans.find((plan) => plan.scheduleKey === 'mailbox.sync:second')?.cronExpression).toBe(
    '30 4 * * 6',
  );
  configs = [{ ...mailbox, syncFrequency: 'daily', syncWeekday: 0 }];
  schedules.enqueueDue();
  schedules.enqueueDue();
  expect(schedules.list('mailbox.sync:')[0]?.nextRunAt).toBe(first.nextRunAt);
  now = first.nextRunAt;
  configs = [
    { ...mailbox, enabled: false },
    { ...mailbox, mailboxKey: 'second' },
  ];
  expect(schedules.enqueueDue()).toEqual([]);
  expect(
    schedules.list('mailbox.sync:').find((item) => item.scheduleKey.endsWith('first'))?.enabled,
  ).toBe(false);
  const second = schedules
    .list('mailbox.sync:')
    .find((item) => item.scheduleKey.endsWith('second'));
  if (!second) throw new Error('Missing new mailbox schedule');
  now = second.nextRunAt;
  const published = schedules.enqueueDue();
  expect(published).toHaveLength(1);
  expect(published[0]?.task.payload).toEqual({ mailboxKey: 'second' });
  now = utcInstant(now + 86_400_000);
  configs = [];
  expect(schedules.enqueueDue()).toEqual([]);
  expect(schedules.list('mailbox.sync:').every((item) => !item.enabled)).toBe(true);
  configs = [mailbox];
  schedules.enqueueDue();
  expect(
    schedules.list('mailbox.sync:').find((item) => item.scheduleKey.endsWith('first'))?.id,
  ).toBe(first.id);
  dispose();
});
