import { it, expect, vi } from 'vitest';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import { SqliteAiSessionRepository } from '../src/persistence/ai-session-repository.js';
import { SqliteCandidateProfileRepository } from '../src/persistence/sqlite-candidate-profile-repository.js';
import { AiSessionService, AiReplyConflictError, aiReplyTimeoutMs } from '../src/ai/service.js';
import { AiReplyExecutor } from '../src/ai/reply.js';
import type { AiMessage } from '../src/ports/ai-sessions.js';
import { CandidateProfileService } from '../src/profile/candidate-profile-service.js';
import { parseCandidateProfile } from '../src/domain/profile/profile.js';
import { OpenAiCompatibleModelClient } from '@jobhunter/common/models';
import { SqliteModelRequestRepository } from '@jobhunter/common/persistence/model-request-repository';
import { SqliteUsageRepository } from '@jobhunter/common/persistence/usage-repository';

it('keeps conversations after project deletion, rejects stale replies and overwrites answers without revisions', async () => {
  const root = await createTemporaryDataRoot('ai-sessions-');
  const db = openSqliteDatabase({ dataRoot: root.path });
  try {
    const clock = { now: () => utcInstant(Date.now()) };
    const ids = new SystemIdGenerator();
    const profiles = new SqliteCandidateProfileRepository(db.client, {
      deleteMatchesForVersions: () => undefined,
      matchResultIds: () => [],
      adviceAgentRunIds: () => [],
      hasAgentRunReferences: () => false,
    });
    const profileService = new CandidateProfileService({ repository: profiles, clock, ids });
    const profile = profileService.createProfile('Test');
    // 人工创建初始版本，无需简历文件或外部模型。
    const effective = parseCandidateProfile({
      targetRoles: [],
      preferences: {
        locations: [],
        companySizes: [],
        employmentTypes: [],
        excludedTerms: [],
        remoteAccepted: null,
      },
      education: [],
      workExperience: [],
      projects: [
        {
          id: 'project-1',
          local_path: '/missing/project',
          name: '项目：详细说明',
          role: null,
          startDate: null,
          endDate: null,
          highlights: ['开发'],
          evidence: [],
        },
      ],
      domains: [],
      yearsOfExperience: null,
      managementExperience: null,
    });
    profiles.appendVersion({
      expectedCurrentVersionId: null,
      version: {
        id: ids.generate() as never,
        profileId: profile.id,
        versionNo: 1,
        resumeDocumentId: null,
        agentRunId: null,
        effective,
        contentHash: 'a'.repeat(64) as never,
        isCurrent: true,
        isCandidate: false,
        baseVersionId: null,
        createdAt: clock.now(),
      },
    });
    const repository = new SqliteAiSessionRepository(db.client);
    const service = new AiSessionService({ repository, profiles, clock, ids });
    expect(service.projects()).toMatchObject([
      { name: '项目', profileProjectId: 'project-1', roots: ['/missing/project'] },
    ]);
    const firstId = ids.generate();
    const input = { promptId: 'cd58e83d-63a2-41c1-ab40-bcefa29cd1b1', title: '未完成的首发' };
    expect(() => service.start(firstId, input, '   ', () => undefined)).toThrow();
    expect(repository.get(firstId)).toBeNull();
    const session = service.create({
      promptId: 'cd58e83d-63a2-41c1-ab40-bcefa29cd1b1',
      title: '模拟面试',
      projectId: service.projects()[0]?.id ?? '',
    });
    service.changeProject({
      id: session.projectId,
      name: '自定: 标题',
      roots: ['/missing/project'],
    });
    expect(service.projects()[0]?.name).toBe('自定: 标题');
    const reply = service.send(session.id, '原回答');
    const before = service.context(session.id, reply.id);
    expect(() =>
      service.update({ id: session.id, promptId: '3304c54d-a586-4e93-a6d5-f9051822c5c7' }),
    ).toThrow();
    service.update({ id: session.id, pinned: true, title: '置顶' });
    expect(service.context(session.id, reply.id).hash).toEqual(before.hash);
    expect(JSON.stringify(before.value)).not.toContain('/missing');
    const user = service.detail(session.id).messages[0];
    if (!user) throw new Error('Expected user message');
    expect(() => service.edit(firstId, user.id, '跨会话修改', user.updatedAt)).toThrow(TypeError);
    expect(() => service.edit(session.id, reply.id, '修改助手', reply.updatedAt)).toThrow(
      TypeError,
    );
    service.edit(session.id, user.id, '修改后的回答', user.updatedAt);
    expect(service.complete(reply, before.hash, '迟到回复')).toBeNull();
    expect(JSON.stringify(service.detail(session.id))).not.toContain('原回答');
    const second = service.send(session.id, '继续');
    const snapshot = service.context(session.id, second.id);
    expect(service.complete(second, snapshot.hash, '好的，请说明项目的设计。')).toMatchObject({
      id: second.id,
      status: 'completed',
      content: '好的，请说明项目的设计。',
    });
    const current = profiles.getCurrentVersion(profile.id);
    if (!current) throw new Error('Expected current profile');
    profileService.applyManualCorrection({
      profileId: profile.id,
      expectedCurrentVersionId: current.id,
      patch: { projects: [] },
    });
    expect(service.projects()[0]?.profileId).toBeNull();
    const third = service.send(session.id, '项目已删除，继续日常对话');
    expect(service.context(session.id, third.id).value.project).toBeNull();
    expect(service.detail(session.id).messages).toHaveLength(6);
    const ledger = new SqliteModelRequestRepository(db.client);
    const model = new OpenAiCompatibleModelClient({
      baseUrl: 'https://fixture.test/v1',
      apiKey: 'fixture',
      model: 'fixture',
      fetchImplementation: () =>
        Promise.resolve(
          Response.json({
            choices: [
              {
                message: {
                  content: JSON.stringify({ content: '可以继续，请说明你希望讨论的问题。' }),
                },
              },
            ],
            usage: { prompt_tokens: 50, completion_tokens: 20 },
          }),
        ),
    });
    const executor = new AiReplyExecutor({
      service,
      prompts: { systemPrompt: () => '面试' },
      saveRequest: (record) => {
        ledger.saveStandalone('ai.reply', record);
      },
      getModel: () => model,
    });
    const drafts: string[] = [];
    await executor.generate({
      reply: third,
      signal: new AbortController().signal,
      stream: true,
      onDraft: (text) => drafts.push(text),
    });
    expect(drafts).toEqual(['可以继续，请说明你希望讨论的问题。']);
    expect(service.detail(session.id).messages.at(-1)).toMatchObject({
      status: 'completed',
      content: '可以继续，请说明你希望讨论的问题。',
    });
    expect(db.client.prepare('SELECT ai_message_id FROM model_requests').pluck().all()).toEqual([
      third.id,
    ]);
    expect(
      db.client.prepare("SELECT COUNT(*) FROM agent_runs WHERE agent_key='ai.reply'").pluck().get(),
    ).toBe(0);
    expect(db.client.prepare('SELECT agent_run_id FROM model_requests').pluck().all()).toEqual([
      null,
    ]);
    expect(
      db.client.prepare("SELECT COUNT(*) FROM tasks WHERE task_type='ai.reply'").pluck().get(),
    ).toBe(0);
    const usage = new SqliteUsageRepository(db.client);
    const scope = {
      start: 0,
      end: Number.MAX_SAFE_INTEGER,
      filters: { status: 'succeeded', application: '', provider: '', model: '', statusCode: '' },
    } as const;
    expect(Array.from(usage.measures(scope))).toHaveLength(1);
    expect(usage.page(scope, 0, 10)).toMatchObject([
      { status: 'succeeded', inputTokens: 50, outputTokens: 20 },
    ]);
    // 直接请求失败只更新消息状态，新一轮对话仍可继续。
    const orphan = service.send(session.id, '直接请求失败场景');
    const gateway = vi.fn(() =>
      Promise.resolve(new Response('private gateway failure', { status: 502 })),
    );
    const observeTiming =
      vi.fn<NonNullable<ConstructorParameters<typeof AiReplyExecutor>[0]['observeTiming']>>();
    const failing = new AiReplyExecutor({
      service,
      prompts: { systemPrompt: () => '面试' },
      getModel: () =>
        new OpenAiCompatibleModelClient({
          baseUrl: 'https://fixture.test/v1',
          apiKey: 'fixture',
          model: 'fixture',
          fetchImplementation: gateway,
        }),
      saveRequest: (record) => {
        ledger.saveStandalone('ai.reply', record);
      },
      observeTiming,
    });
    await expect(
      failing.generate({ reply: orphan, stream: true, signal: new AbortController().signal }),
    ).rejects.toMatchObject({ category: 'temporary' });
    expect(gateway).toHaveBeenCalledOnce();
    expect(observeTiming).toHaveBeenCalledOnce();
    const timing = observeTiming.mock.calls[0]?.[0];
    expect(timing).toMatchObject({
      messageId: orphan.id,
      operation: 'send',
      outcome: 'temporary',
      firstBodyMs: null,
      attempts: [{ model: 'fixture', statusCode: 502, transportError: null, firstTokenMs: null }],
    });
    const attempt = timing?.attempts[0];
    expect(attempt?.durationMs).toEqual(expect.any(Number));
    expect(attempt?.requestId).toEqual(expect.any(String));
    expect(JSON.stringify(observeTiming.mock.calls)).not.toContain('private gateway failure');
    expect(service.detail(session.id).messages.at(-1)?.status).toBe('failed');
    expect(() => service.send(session.id, '新一轮对话')).not.toThrow();
    db.client.prepare('DELETE FROM candidate_profiles WHERE id=?').run(profile.id);
    expect(service.projects()[0]?.profileId).toBeNull();
    service.delete(session.id);
    expect(usage.page(scope, 0, 10)).toMatchObject([{ status: 'succeeded', agent: 'ai.reply' }]);
    expect(db.client.pragma('foreign_key_check')).toEqual([]);
  } finally {
    db.close();
    await root.cleanup();
  }
});

it('恢复过期占位，同一回答只重试一次，迟到的结果和异常不改变新一轮生成', async () => {
  const root = await createTemporaryDataRoot('ai-retry-');
  const db = openSqliteDatabase({ dataRoot: root.path });
  try {
    let now = Date.now();
    const repository = new SqliteAiSessionRepository(db.client);
    const service = new AiSessionService({
      repository,
      profiles: new SqliteCandidateProfileRepository(db.client, {
        deleteMatchesForVersions: () => undefined,
        matchResultIds: () => [],
        adviceAgentRunIds: () => [],
        hasAgentRunReferences: () => false,
      }),
      clock: { now: () => utcInstant(now) },
      ids: new SystemIdGenerator(),
    });
    const session = service.create({
      promptId: 'cd58e83d-63a2-41c1-ab40-bcefa29cd1b1',
      title: '重试',
    });
    const send = (text: string): AiMessage => service.send(session.id, text);
    const last = (): AiMessage | undefined => service.detail(session.id).messages.at(-1);
    const reads = vi.spyOn(repository, 'messages');
    const old = send('原始回答');
    expect(reads).toHaveBeenCalledExactlyOnceWith(session.id, Number.MAX_SAFE_INTEGER, 1);
    const snapshot = service.context(session.id, old.id);
    expect(() => send('重复')).toThrow(AiReplyConflictError);
    now += aiReplyTimeoutMs;
    expect(last()?.status).toBe('failed');
    reads.mockClear();
    const retry = service.retry(session.id, old.id, old.updatedAt);
    expect(reads).toHaveBeenCalledExactlyOnceWith(session.id, Number.MAX_SAFE_INTEGER, 1);
    expect(() => service.retry(session.id, old.id, old.updatedAt)).toThrow(AiReplyConflictError);
    expect(service.complete(old, snapshot.hash, '迟到')).toBeNull();
    service.fail(old);
    expect(last()).toEqual(retry);
    expect(service.context(session.id, retry.id).value.messages).toEqual([
      { role: 'user', content: '原始回答' },
    ]);
    service.fail(retry);
    const failed = last();
    if (!failed) throw new Error('Missing reply');
    const renewed = service.retry(session.id, failed.id, failed.updatedAt);
    expect(service.detail(session.id).messages).toHaveLength(2);
    now = renewed.updatedAt + aiReplyTimeoutMs;
    expect(send('恢复新一轮').id).not.toBe(renewed.id);

    // 同一会话每轮重新装配角色，覆盖值随请求冻结，不参与在途回复的指纹复核。
    let role = '第一轮面试';
    const seen: string[] = [];
    const prompts = { systemPrompt: () => role };
    // 预算保护分别覆盖调用前与收到真实用量之后的拒绝。
    let calls = 0;
    const executor = new AiReplyExecutor({
      service,
      prompts,
      saveRequest: () => undefined,
      getModel: () => ({
        metadata: {
          provider: 'fixture',
          model: 'fixture',
          config: {},
          costCurrency: 'USD',
          pricingVersion: 'fixture',
        },
        complete: (request) => {
          calls++;
          seen.push(request.systemPrompt);
          if (calls <= 2) {
            role = '第二轮面试';
            return Promise.resolve({
              kind: 'output',
              output: { content: '下一题' },
              usage: { inputTokens: 1, outputTokens: 1, estimatedCostMicros: 0 },
            });
          }
          return Promise.resolve({
            kind: 'output',
            output: { content: '不应提交' },
            usage: { inputTokens: 1, outputTokens: 1, estimatedCostMicros: 500_001 },
          });
        },
      }),
    });
    const first = last();
    if (!first) throw new Error('Missing first reply');
    const signal = new AbortController().signal;
    await executor.generate({ reply: first, stream: true, signal });
    await executor.generate({ reply: send('换个角度追问'), stream: false, signal });
    expect(seen[0]).toContain('第一轮面试');
    expect(seen[1]).toContain('第二轮面试');
    send('单轮超额');
    const run = async (): Promise<void> => {
      const reply = last();
      if (!reply) throw new Error('Missing reply');
      await expect(
        executor.generate({ reply, stream: false, signal: new AbortController().signal }),
      ).rejects.toMatchObject({ category: 'budget_exceeded' });
      expect(last()).toMatchObject({ status: 'failed', content: '' });
    };
    await run();
    for (let i = 0; i < 5; i++) {
      const message = send('文'.repeat(20_000));
      if (i < 4) service.fail(message);
    }
    await run();
    expect(calls).toBe(3);
  } finally {
    db.close();
    await root.cleanup();
  }
});
