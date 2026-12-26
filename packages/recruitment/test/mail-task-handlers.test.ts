import { assertExamples } from '../../../scripts/test/examples.js';
import { contentHash, parseId, utcInstant, type TaskId } from '@jobhunter/common/domain';
import type { RecruitmentMailClassification } from '@jobhunter/recruitment/domain';
import type {
  ExternalMailMessage,
  MailboxConfig,
  MailboxConnector,
} from '@jobhunter/recruitment/mail-contracts';
import { MailConnectorError } from '@jobhunter/recruitment/mail-contracts';
import { recruitmentMailPolicyVersion } from '../src/mail/application/mail-task-handlers.js';
import { describe, expect, it, vi } from 'vitest';
import {
  createMailboxSyncTaskHandler,
  MailClassificationService,
  type RecruitmentMailClassificationPort,
  type RecruitmentMailMessageRef,
  type RecruitmentMailProcessingRepository,
} from '../src/mail/application/mail-task-handlers.js';
import type { RecruitmentMailClassificationResult } from '../src/mail/application/mail-classifier.js';
import type { MailSyncService } from '../src/mail/application/mail-sync-service.js';
import type { TaskHandlerContext } from '@jobhunter/common/tasks';

const mailbox: MailboxConfig = {
  mailboxKey: 'mailbox-1',
  providerKey: 'imap',
  maskedAddress: 't***@example.test',
  credentialRef: 'mailbox:1',
  folders: ['INBOX'],
  initialLookbackDays: 30,
  enabled: true,
};

const message: ExternalMailMessage = {
  mailboxKey: mailbox.mailboxKey,
  providerKey: 'imap',
  externalMessageKey: 'INBOX:1:2',
  folderId: 'INBOX',
  threadKey: null,
  receivedAt: 1_760_000_000_000,
  contentVersion: '1:2',
  sourceUrl: null,
  changeKind: 'added',
  subject: '示例科技面试邀请',
  fromName: '招聘团队',
  fromAddress: 'recruit@example.test',
  textBody: '请参加后端工程师岗位面试，申请编号 APP-100。',
  htmlBody: null,
  headers: {},
};

/** 已发现且尚未分类的邮件引用。 */
const pendingMessage: RecruitmentMailMessageRef = {
  ...message,
  id: 'message-ref-1',
  processingStatus: 'discovered',
  lastClassifierVersion: null,
};

/** 构造任务上下文，确保测试覆盖 Worker 的取消信号、检查点和提交时间。 */
function context(
  controller = new AbortController(),
): TaskHandlerContext & { readonly taskId: TaskId } {
  return {
    taskId: parseId('018f0000-0000-7000-8000-000000000201', 'Task'),
    signal: controller.signal,
    clock: { now: () => utcInstant(1_760_000_100_000) },
    logger: {
      info(event, fields) {
        void event;
        void fields;
      },
      warn(event, fields) {
        void event;
        void fields;
      },
      error(event, fields) {
        void event;
        void fields;
      },
    },
    services: {},
  };
}

/** 创建已通过边界校验的分类结果，按测试需要覆盖关键字段。 */
function classification(
  overrides: Partial<RecruitmentMailClassification> = {},
): RecruitmentMailClassificationResult {
  const value: RecruitmentMailClassification = {
    eventType: 'interview_invited',
    decision: 'accepted',
    companyName: '示例科技',
    roleTitle: '后端工程师',
    applicationKey: 'APP-100',
    effectiveAt: utcInstant(message.receivedAt),
    schedule: {
      activityType: 'interview',
      scheduledStartAt: utcInstant(1_760_100_000_000),
      scheduledEndAt: null,
      deadlineAt: null,
      scheduledStartLocalDate: null,
      scheduledEndLocalDate: null,
      deadlineLocalDate: null,
      previousScheduledStartAt: null,
      previousScheduledStartLocalDate: null,
      timePrecision: 'exact_time',
      timezoneSource: 'explicit',
      timezoneText: '北京时间',
      stageLabel: '技术一面',
    },
    location: null,
    meetingUrl: null,
    actionUrl: null,
    recruiterName: null,
    confidence: 0.96,
    evidence: ['示例科技面试邀请'],
    classifierKind: 'agent',
    classifierVersion: 'v1',
    ...overrides,
  };
  return {
    classification: value,
    candidate: {
      candidate: value.eventType !== 'not_recruiting',
      confidence: value.eventType === 'not_recruiting' ? 'excluded' : 'strong',
      reasonCodes: ['test'],
      policyVersion: 'candidate-rules-v4',
    },
    agentRunId: value.classifierKind === 'agent' ? 'agent-run-1' : null,
    modelStatus: value.classifierKind === 'agent' ? 'succeeded' : 'not_needed',
  };
}

/** 记录分类阶段的持久化副作用，不模拟数据库实现细节。 */
class RecordingRepository implements RecruitmentMailProcessingRepository {
  public listPendingReferences(
    mailboxKey: string,
    afterId: string,
  ): readonly RecruitmentMailMessageRef[] {
    void mailboxKey;
    void afterId;
    return [];
  }

  public readonly updates: Parameters<
    RecruitmentMailProcessingRepository['updateMessageStatus']
  >[0][] = [];
  public readonly events: Parameters<
    RecruitmentMailProcessingRepository['appendAcceptedApplicationEvent']
  >[0][] = [];

  public findMessageRef(id: string): RecruitmentMailMessageRef | null {
    return id === pendingMessage.id ? { ...pendingMessage } : null;
  }

  public updateMessageStatus(
    input: Parameters<RecruitmentMailProcessingRepository['updateMessageStatus']>[0],
  ): void {
    this.updates.push(input);
  }

  public appendAcceptedApplicationEvent(
    input: Parameters<RecruitmentMailProcessingRepository['appendAcceptedApplicationEvent']>[0],
  ): boolean {
    this.events.push(input);
    return true;
  }
}

/** 创建只返回正文的连接器；发现和健康检查不属于本处理器测试范围。 */
function connector(): MailboxConnector {
  return {
    metadata: {
      providerKey: 'imap',
      version: 'test-v1',
      authKind: 'app_password',
      incrementalMode: 'imap_uid',
      folderMode: 'folders',
      supportsStableMessageId: true,
      supportStatus: 'experimental',
    },
    listFolders: () => Promise.resolve([]),
    discoverChanges: () => {
      throw new Error('Not used by classification tests.');
    },
    fetchMessage: () => Promise.resolve(message),
    healthCheck: () => Promise.resolve({ status: 'healthy', checkedAt: 0 }),
  };
}

/** 稳定的内部引用 ID 计算替身，避免测试接触持久化哈希细节。 */
const messageRefIdOf = (): string => 'message-ref-1';

describe('mailbox sync task handler', () => {
  it('distinguishes temporary scan errors from revoked authorization', async () => {
    const sync = vi
      .fn<MailSyncService['sync']>()
      .mockRejectedValueOnce(new MailConnectorError('network_temporary', 'offline'))
      .mockRejectedValueOnce(new MailConnectorError('authentication_required', 'invalid_grant'));
    const handler = createMailboxSyncTaskHandler({
      configs: { list: () => Promise.resolve([mailbox]) },
      connectorFor: connector,
      service: { sync } as unknown as MailSyncService,
      classification: { pending: () => [] } as unknown as MailClassificationService,
    });
    const run = (): ReturnType<typeof handler.execute> =>
      handler.execute(context(), { mailboxKey: mailbox.mailboxKey });
    await expect(run()).rejects.toMatchObject({ category: 'network_temporary' });
    await expect(run()).rejects.toMatchObject({
      category: 'invalid_config',
      safeSummary: '邮箱授权已失效，请重新连接邮箱。',
    });
  });

  assertExamples(['backlog', 'page'])('isolates a missing message from the %s', async (origin) => {
    const repository = new RecordingRepository();
    const missing = pendingMessage;
    const next = { ...message, externalMessageKey: 'INBOX:1:3' };
    const mail = connector();
    vi.spyOn(mail, 'fetchMessage')
      .mockRejectedValueOnce(new MailConnectorError('message_not_found', 'Message missing.'))
      .mockResolvedValue(next);
    vi.spyOn(repository, 'listPendingReferences').mockImplementation((_key, after) =>
      origin === 'backlog' && !after ? [missing] : [],
    );
    const classify = vi.fn().mockResolvedValue(classification());
    const configs = { list: () => Promise.resolve([mailbox]) };
    const connectorFor = (): ReturnType<typeof connector> => mail;
    const service = new MailClassificationService({
      configs,
      connectorFor,
      classifier: { classify },
      repository,
      messageRefIdOf: (_key, externalKey) =>
        externalKey === message.externalMessageKey ? missing.id : 'next-ref',
      createId: () => 'fixture-event',
    });
    const sync = vi.fn<MailSyncService['sync']>(
      async (_config, _connector, _ref, _signal, control) => {
        if (!control) throw new Error('Missing page control');
        await control.processPage(origin === 'page' ? [missing, next] : [next]);
        control.onPageCommitted?.({ lastUid: 3 });
        return { pages: 1, messages: 1, cursor: null };
      },
    );
    const checkpoint = vi.fn();
    const taskContext = context();
    const warn = vi.spyOn(taskContext.logger, 'warn');
    const handler = createMailboxSyncTaskHandler({
      configs,
      connectorFor,
      service: { sync } as unknown as MailSyncService,
      classification: service,
    });
    await expect(
      handler.execute({ ...taskContext, checkpoint }, { mailboxKey: mailbox.mailboxKey }),
    ).resolves.toMatchObject({ pages: 1, classified: 1 });
    expect(repository.updates).toMatchObject([
      { id: missing.id, status: 'ignored' },
      { id: 'next-ref', status: 'accepted' },
    ]);
    expect(classify).toHaveBeenCalledOnce();
    expect(checkpoint).toHaveBeenCalledWith({ completedCursors: [{ lastUid: 3 }] });
    expect(warn).toHaveBeenCalledWith('mailbox.messages_unavailable', { unavailable: 1 });
  });

  it('replays persisted backlog independently of the cursor and rejects a failed page', async () => {
    const failure = new Error('temporary');
    const classifyOne = vi.fn().mockRejectedValueOnce(failure).mockResolvedValue('accepted');
    const sync = vi.fn<MailSyncService['sync']>(
      async (_config, _connector, _credential, _signal, options) => {
        if (!options) throw new Error('Missing page control');
        await options.processPage([{ ...message, externalMessageKey: 'new' }]);
        return { pages: 1, messages: 1, cursor: null };
      },
    );
    const handler = createMailboxSyncTaskHandler({
      configs: { list: () => Promise.resolve([mailbox]) },
      connectorFor: () => connector(),
      service: { sync } as unknown as MailSyncService,
      classification: {
        pending: (_key: string, after: string) => (after ? [] : [{ ...message, id: 'old' }]),
        classifyOne,
      } as unknown as MailClassificationService,
    });
    await expect(handler.execute(context(), { mailboxKey: mailbox.mailboxKey })).rejects.toBe(
      failure,
    );
    expect(classifyOne).toHaveBeenCalledTimes(2);
    expect(classifyOne.mock.calls[0]?.[0]).toMatchObject({
      taskId: context().taskId,
      reference: { id: 'old' },
    });
    // 1、发现阶段有失败时 processPage 必须向上传播，不能提交该页游标。
    classifyOne.mockRejectedValue(failure);
    await expect(handler.execute(context(), { mailboxKey: mailbox.mailboxKey })).rejects.toBe(
      failure,
    );
  });

  it('scopes a task to a single mailbox and runs page classification inline', async () => {
    const sync = vi
      .fn<MailSyncService['sync']>()
      .mockImplementation((_config, _connector, _credentialRef, signal, control) => {
        void signal;
        // 模拟一页两封引用的同步过程：保存后由控制钩子分类并落检查点。
        void control?.processPage([
          { ...message },
          { ...message, externalMessageKey: 'INBOX:1:3' },
        ]);
        control?.onPageCommitted?.({ INBOX: { lastUid: 20 } });
        return Promise.resolve({ pages: 1, messages: 2, cursor: null });
      });
    const checkpoints: unknown[] = [];
    const controller = new AbortController();
    const base = context(controller);
    const handler = createMailboxSyncTaskHandler({
      configs: { list: () => Promise.resolve([mailbox]) },
      connectorFor: () => connector(),
      service: { sync } as unknown as MailSyncService,
      classification: {
        pending: () => [],
        classifyOne: () => Promise.resolve('accepted'),
      } as unknown as MailClassificationService,
    });

    const output = await handler.execute(
      { ...base, checkpoint: (value) => checkpoints.push(value) },
      { mailboxKey: mailbox.mailboxKey },
    );

    expect(handler.taskType).toBe('mailbox.sync@v1');
    expect(handler.concurrencyKey?.({ mailboxKey: mailbox.mailboxKey })).toBe(
      'mailbox-sync:mailbox-1',
    );
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync.mock.calls[0]?.[0]).toMatchObject({ mailboxKey: mailbox.mailboxKey });
    expect(output).toMatchObject({ mailboxKey: mailbox.mailboxKey, pages: 1, messages: 2 });
    expect(checkpoints).toHaveLength(1);
  });

  it('rejects a payload without a mailbox key', () => {
    const handler = createMailboxSyncTaskHandler({
      configs: { list: () => Promise.resolve([mailbox]) },
      connectorFor: () => connector(),
      service: { sync: vi.fn() } as unknown as MailSyncService,
      classification: {
        pending: () => [],
        classifyOne: () => Promise.resolve(null),
      } as unknown as MailClassificationService,
    });

    expect(() => handler.payloadSchema.parse({})).toThrow();
    expect(() => handler.payloadSchema.parse({ mailboxKey: mailbox.mailboxKey })).not.toThrow();
  });

  it('fails with invalid_config when the mailbox is disabled or unknown', async () => {
    const handler = createMailboxSyncTaskHandler({
      configs: { list: () => Promise.resolve([{ ...mailbox, enabled: false }]) },
      connectorFor: () => connector(),
      service: { sync: vi.fn() } as unknown as MailSyncService,
      classification: {
        pending: () => [],
        classifyOne: () => Promise.resolve(null),
      } as unknown as MailClassificationService,
    });

    await expect(
      handler.execute(context(), { mailboxKey: mailbox.mailboxKey }),
    ).rejects.toMatchObject({ category: 'invalid_config' });
  });
});

/** 使用固定分类端口运行单邮件分类，便于验证事件提交门槛。 */
async function execute(result: RecruitmentMailClassificationResult): Promise<{
  output: Awaited<ReturnType<MailClassificationService['classifyOne']>>;
  repository: RecordingRepository;
}> {
  const repository = new RecordingRepository();
  const classifier: RecruitmentMailClassificationPort = { classify: () => Promise.resolve(result) };
  const service = new MailClassificationService({
    configs: { list: () => Promise.resolve([mailbox]) },
    connectorFor: () => connector(),
    classifier,
    repository,
    messageRefIdOf,
    createId: () => 'event-1',
  });
  const output = await service.classifyOne({
    reference: message,
    signal: new AbortController().signal,
    now: () => 1_760_000_100_000,
  });
  return { output, repository };
}

describe('mail classification service', () => {
  it('persists model failures for replay and scopes each message version', async () => {
    const repository = new RecordingRepository();
    const classify = vi.fn().mockRejectedValue(new Error('temporary'));
    const service = new MailClassificationService({
      configs: { list: () => Promise.resolve([mailbox]) },
      connectorFor: () => connector(),
      classifier: { classify },
      repository,
      messageRefIdOf,
      createId: () => 'event',
    });
    await expect(
      service.classifyOne({
        taskId: context().taskId,
        reference: message,
        signal: context().signal,
        now: () => 100,
      }),
    ).rejects.toThrow();
    expect(repository.updates[0]).toMatchObject({
      status: 'failed',
      classifierVersion: recruitmentMailPolicyVersion,
    });
    expect(classify.mock.calls[0]?.[2]).toEqual({
      taskId: context().taskId,
      stepKey: 'mail.classify',
      resourceKey: JSON.stringify([
        message.mailboxKey,
        message.externalMessageKey,
        message.contentVersion,
      ]),
    });
  });

  it('persists an accepted event only when application identity is complete', async () => {
    const { output, repository } = await execute(classification());

    expect(output).toBe('accepted');
    expect(repository.events).toHaveLength(1);
    expect(repository.events[0]).toMatchObject({
      companyName: '示例科技',
      roleTitle: '后端工程师',
      mailMessageRefId: 'message-ref-1',
      agentRunId: 'agent-run-1',
      eventType: 'interview_invited',
    });
    expect(repository.events[0]?.externalApplicationKeyHash).toBe(
      contentHash({ mailboxKey: mailbox.mailboxKey, applicationKey: 'APP-100' }),
    );
    expect(JSON.parse(repository.events[0]?.payloadJson ?? '{}')).toMatchObject({
      schedule: {
        activityType: 'interview',
        scheduledStartAt: 1_760_100_000_000,
        timePrecision: 'exact_time',
      },
    });
    expect(repository.updates[0]?.status).toBe('accepted');
  });

  it('derives a stable application identity for an accepted schedule without an external key', async () => {
    const { output, repository } = await execute(classification({ applicationKey: null }));

    expect(output).toBe('accepted');
    expect(repository.events).toHaveLength(1);
    expect(repository.events[0]).toMatchObject({
      externalApplicationKeyHash: null,
      companyName: '示例科技',
      roleTitle: '后端工程师',
    });
    expect(repository.events[0]?.applicationId).toBe(
      `mail-app-${contentHash({
        mailboxKey: mailbox.mailboxKey,
        identityKind: 'schedule_company_role',
        companyName: '示例科技',
        roleTitle: '后端工程师',
      }).slice(0, 40)}`,
    );
    expect(repository.updates[0]?.status).toBe('accepted');
  });

  it('keeps an explicit schedule when its mail template omits the role title', async () => {
    const { output, repository } = await execute(
      classification({ applicationKey: null, roleTitle: null }),
    );

    expect(output).toBe('accepted');
    expect(repository.events).toHaveLength(1);
    expect(repository.events[0]).toMatchObject({
      companyName: '示例科技',
      roleTitle: '未知',
      externalApplicationKeyHash: null,
    });
    expect(repository.events[0]?.applicationId).toBe(
      `mail-app-${contentHash({
        mailboxKey: mailbox.mailboxKey,
        identityKind: 'schedule_message',
        messageRefId: 'message-ref-1',
      }).slice(0, 40)}`,
    );
  });

  it('keeps a non-schedule result without an external application key for review', async () => {
    const { output, repository } = await execute(
      classification({ applicationKey: null, schedule: null }),
    );

    expect(output).toBe('needs_review');
    expect(repository.events).toEqual([]);
    expect(repository.updates[0]?.status).toBe('needs_review');
  });

  it('records a stable negative without creating an application event', async () => {
    const { output, repository } = await execute(
      classification({
        eventType: 'not_recruiting',
        decision: 'ignored',
        companyName: null,
        roleTitle: null,
        applicationKey: null,
        confidence: 0.95,
        classifierKind: 'rules',
        classifierVersion: 'candidate-rules-v4',
      }),
    );

    expect(output).toBe('ignored');
    expect(repository.events).toEqual([]);
    expect(repository.updates[0]).toMatchObject({
      status: 'ignored',
      classifierKind: 'rules',
      classifierVersion: recruitmentMailPolicyVersion,
    });
  });

  it('skips a reference already committed under the current policy', async () => {
    const repository = new RecordingRepository();
    repository.findMessageRef = () => ({
      ...message,
      id: 'message-ref-1',
      processingStatus: 'accepted',
      lastClassifierVersion: recruitmentMailPolicyVersion,
    });
    const classifier: RecruitmentMailClassificationPort = {
      classify: () => Promise.reject(new Error('must not be called')),
    };
    const service = new MailClassificationService({
      configs: { list: () => Promise.resolve([mailbox]) },
      connectorFor: () => connector(),
      classifier,
      repository,
      messageRefIdOf,
      createId: () => 'event-1',
    });

    const output = await service.classifyOne({
      reference: message,
      signal: new AbortController().signal,
      now: () => 1_760_000_100_000,
    });

    expect(output).toBeNull();
    expect(repository.events).toEqual([]);
    expect(repository.updates).toEqual([]);
  });

  it('maps an aborted classification to a cancelled task', async () => {
    const controller = new AbortController();
    const repository = new RecordingRepository();
    const service = new MailClassificationService({
      configs: { list: () => Promise.resolve([mailbox]) },
      connectorFor: () => connector(),
      classifier: {
        classify: () => {
          controller.abort();
          return Promise.reject(new Error('sensitive provider error'));
        },
      },
      repository,
      messageRefIdOf,
      createId: () => 'event-1',
    });

    await expect(
      service.classifyOne({
        reference: message,
        signal: controller.signal,
        now: () => 1_760_000_100_000,
      }),
    ).rejects.toMatchObject({ category: 'cancelled', message: 'Mailbox task was cancelled.' });
    expect(repository.updates).toEqual([]);
  });
});
