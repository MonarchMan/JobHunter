import { assertExamples } from '../../../scripts/test/examples.js';
import { contentHash, parseId, utcInstant, type TaskId } from '@jobhunter/common/domain';
import type { RecruitmentMailClassification } from '@jobhunter/recruitment/domain';
import {
  type ExternalMailMessage,
  type MailboxConfig,
  type MailboxConnector,
  MailConnectorError,
  type MailboxRuntimeState,
} from '@jobhunter/recruitment/mail-contracts';
import {
  recruitmentMailPolicyVersion,
  createMailboxSyncTaskHandler,
  MailClassificationService,
  type RecruitmentMailClassificationPort,
  type RecruitmentMailMessageRef,
  type RecruitmentMailProcessingRepository,
} from '../src/mail/application/mail-task-handlers.js';
import { describe, expect, it, vi } from 'vitest';
import type { RecruitmentMailClassificationResult } from '../src/mail/application/mail-classifier.js';
import {
  MailSyncService,
  type MailRuntimeStatePort,
} from '../src/mail/application/mail-sync-service.js';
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

/** 每个场景记录分类状态与提交事件，保留端口的真实参数类型。 */
type Repo = RecruitmentMailProcessingRepository;
type RecordingRepo = Repo & {
  updates: Parameters<Repo['updateMessageStatus']>[0][];
  events: Parameters<Repo['appendAcceptedApplicationEvent']>[0][];
};
function recordingRepository(): RecordingRepo {
  const updates: Parameters<Repo['updateMessageStatus']>[0][] = [];
  const events: Parameters<Repo['appendAcceptedApplicationEvent']>[0][] = [];
  const repository: Repo = {
    listPendingReferences: () => [],
    findMessageRef: (id) => (id === pendingMessage.id ? { ...pendingMessage } : null),
    updateMessageStatus(input) {
      updates.push(input);
    },
    appendAcceptedApplicationEvent(input) {
      events.push(input);
      return true;
    },
  };
  return Object.assign(repository, { updates, events });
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

const payload = { mailboxKey: mailbox.mailboxKey };
const configs = { list: () => Promise.resolve([mailbox]) };

/** 按场景提供扫描和分类端口，默认无积压。 */
function syncHandler(
  sync: MailSyncService['sync'],
  classification: Partial<Pick<MailClassificationService, 'pending' | 'classifyOne'>> = {},
  enabled = true,
): ReturnType<typeof createMailboxSyncTaskHandler> {
  return createMailboxSyncTaskHandler({
    configs: { list: () => Promise.resolve([{ ...mailbox, enabled }]) },
    connectorFor: connector,
    service: { sync } as MailSyncService,
    classification: { pending: () => [], ...classification } as MailClassificationService,
  });
}

describe('mailbox sync task handler', () => {
  it('distinguishes temporary scan errors from revoked authorization', async () => {
    const sync = vi
      .fn<MailSyncService['sync']>()
      .mockRejectedValueOnce(new MailConnectorError('network_temporary', 'offline'))
      .mockRejectedValueOnce(new MailConnectorError('authentication_required', 'invalid_grant'));
    const handler = syncHandler(sync);
    const run = (): ReturnType<typeof handler.execute> => handler.execute(context(), payload);
    await expect(run()).rejects.toMatchObject({ category: 'network_temporary' });
    await expect(run()).rejects.toMatchObject({
      category: 'invalid_config',
      safeSummary: '邮箱授权已失效，请重新连接邮箱。',
    });
  });

  assertExamples(['backlog', 'page'])('isolates a missing message from the %s', async (origin) => {
    const repository = recordingRepository();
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
        control.onPageCommitted?.({ INBOX: { lastUid: 3 } });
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
    expect(handler.taskType).toBe('mailbox.sync@v1');
    expect(handler.concurrencyKey?.(payload)).toBe('mailbox-sync:mailbox-1');
    await expect(handler.execute({ ...taskContext, checkpoint }, payload)).resolves.toMatchObject({
      pages: 1,
      classified: 1,
    });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync.mock.calls[0]?.[0]).toMatchObject(payload);
    expect(repository.updates).toMatchObject([
      { id: missing.id, status: 'ignored' },
      { id: 'next-ref', status: 'accepted' },
    ]);
    expect(classify).toHaveBeenCalledOnce();
    expect(checkpoint).toHaveBeenCalledWith({ completedCursors: [{ INBOX: { lastUid: 3 } }] });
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
    const handler = syncHandler(sync, {
      pending: (_key, after) => (after ? [] : [{ ...pendingMessage, id: 'old' }]),
      classifyOne,
    });
    await expect(handler.execute(context(), payload)).rejects.toBe(failure);
    expect(classifyOne).toHaveBeenCalledTimes(2);
    expect(classifyOne.mock.calls[0]?.[0]).toMatchObject({
      taskId: context().taskId,
      reference: { id: 'old' },
    });
    // 1、发现阶段有失败时 processPage 必须向上传播，不能提交该页游标。
    classifyOne.mockRejectedValue(failure);
    await expect(handler.execute(context(), payload)).rejects.toBe(failure);
  });

  it('校验邮箱键，禁用邮箱不发起扫描', async () => {
    const sync = vi.fn();
    const handler = syncHandler(sync, {}, false);
    expect(() => handler.payloadSchema.parse({})).toThrow();
    expect(handler.payloadSchema.parse(payload)).toMatchObject(payload);
    await expect(handler.execute(context(), payload)).rejects.toMatchObject({
      category: 'invalid_config',
    });
    expect(sync).not.toHaveBeenCalled();
  });
});

/** 复用单封邮件的身份、引用和时钟。 */
function classificationRun(
  classify: RecruitmentMailClassificationPort['classify'],
  controller = new AbortController(),
): { repository: RecordingRepo; run: () => ReturnType<MailClassificationService['classifyOne']> } {
  const repository = recordingRepository();
  const service = new MailClassificationService({
    configs,
    connectorFor: connector,
    classifier: { classify },
    repository,
    messageRefIdOf,
    createId: () => 'event-1',
  });
  const run = (): ReturnType<MailClassificationService['classifyOne']> =>
    service.classifyOne({
      taskId: context().taskId,
      reference: message,
      signal: controller.signal,
      now: () => 1_760_000_100_000,
    });
  return { run, repository };
}

/** 用固定模型输出验证日程与申请归属。 */
async function execute(result: RecruitmentMailClassificationResult): Promise<{
  output: Awaited<ReturnType<MailClassificationService['classifyOne']>>;
  repository: RecordingRepo;
}> {
  const { run, repository } = classificationRun(() => Promise.resolve(result));
  return { output: await run(), repository };
}

describe('mail classification service', () => {
  it('persists model failures for replay and scopes each message version', async () => {
    const classify = vi.fn().mockRejectedValue(new Error('temporary'));
    const { repository, run } = classificationRun(classify);
    await expect(run()).rejects.toThrow();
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

  it.each(['后端工程师', null])('无外部申请编号时按日程及职位 %s 归属', async (roleTitle) => {
    const { output, repository } = await execute(
      classification({ applicationKey: null, roleTitle }),
    );
    const identity = roleTitle
      ? { identityKind: 'schedule_company_role', companyName: '示例科技', roleTitle }
      : { identityKind: 'schedule_message', messageRefId: 'message-ref-1' };
    expect(output).toBe('accepted');
    expect(repository.events).toMatchObject([
      {
        companyName: '示例科技',
        roleTitle: roleTitle ?? '未知',
        externalApplicationKeyHash: null,
        applicationId:
          'mail-app-' + contentHash({ mailboxKey: mailbox.mailboxKey, ...identity }).slice(0, 40),
      },
    ]);
    expect(repository.updates[0]?.status).toBe('accepted');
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
    const classify = vi.fn();
    const { repository, run } = classificationRun(classify);
    repository.findMessageRef = () => ({
      ...message,
      id: 'message-ref-1',
      processingStatus: 'accepted',
      lastClassifierVersion: recruitmentMailPolicyVersion,
    });
    expect(await run()).toBeNull();
    expect(classify).not.toHaveBeenCalled();
    expect(repository.events).toEqual([]);
    expect(repository.updates).toEqual([]);
  });

  it('maps an aborted classification to a cancelled task', async () => {
    const controller = new AbortController();
    const { run, repository } = classificationRun(() => {
      controller.abort();
      return Promise.reject(new Error('sensitive provider error'));
    }, controller);
    await expect(run()).rejects.toMatchObject({
      category: 'cancelled',
      message: 'Mailbox task was cancelled.',
    });
    expect(repository.updates).toEqual([]);
  });
});

it.each([29, 31])('上次同步距今 %i 天时按回溯窗口决定是否复用游标', async (days) => {
  const now = 1_800_000_000_000;
  const lastSuccessAt = now - days * 86_400_000;
  const source = connector();
  const state: MailboxRuntimeState = {
    generation: 2,
    connectorVersion: source.metadata.version,
    cursor: { folders: { INBOX: { lastUid: 10 } } },
    lastSuccessAt,
    lastFailureAt: null,
    lastErrorCategory: null,
    updatedAt: lastSuccessAt,
  };
  const write = vi.fn<MailRuntimeStatePort['write']>();
  const runtime: MailRuntimeStatePort = { read: () => Promise.resolve(state), write };
  const service = new MailSyncService(
    { saveMessageRefs: () => Promise.resolve() },
    runtime,
    () => now,
  );
  source.discoverChanges = async function* (_context, request) {
    expect(request).toMatchObject({ cursor: days > 30 ? null : state.cursor, lookbackDays: 30 });
    yield await Promise.resolve({
      messages: [],
      nextCursor: { folders: { INBOX: { lastUid: 20 } } },
      hasMore: false,
    });
  };
  await service.sync(mailbox, source, mailbox.credentialRef);
  expect(write.mock.lastCall?.[1]).toMatchObject({
    generation: 3,
    connectorVersion: source.metadata.version,
    lastSuccessAt: now,
    lastErrorCategory: null,
    updatedAt: now,
  });
});
