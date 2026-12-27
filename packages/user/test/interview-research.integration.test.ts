import path from 'node:path';
import { openUserFixture, sequentialIds } from './fixtures/database.js';
import { researchBrief } from './fixtures/research-brief.js';
import { researchTaskSelect } from '../src/persistence/research-task-sql.js';
import { NodeResearchDelivery } from '@jobhunter/user/persistence/research-delivery';
import {
  createExperienceResearchTaskHandler,
  ExperienceResearchBundleError,
  ExperienceResearchConflictError,
  ExperienceResearchService,
  renderCommunityResearchPrompt,
} from '@jobhunter/user/interview';
import { HandlerRegistry, TaskService } from '@jobhunter/common/tasks';
import type { ExternalResearchExecutor } from '@jobhunter/user/ports/index';
import { contentHash, utcInstant, type Clock, type UtcInstant } from '@jobhunter/common/domain';
import {
  communityQuestionFingerprint,
  communityResearchSchemaVersion,
  researchRequestFingerprint,
  type CommunityResearchBundle,
  type ExperienceResearchBrief,
} from '@jobhunter/user/domain';
import { describe, expect, it, vi, onTestFinished } from 'vitest';
import {
  openSqliteDatabase,
  type SqliteDatabaseHandle,
} from '@jobhunter/common/persistence/connection';
import { SqliteArtifactStore } from '@jobhunter/user/persistence/artifact-store';
import { SqliteInterviewResearchRepository } from '@jobhunter/user/persistence/interview-research-repository';
import { SqliteInterviewTaskPublisher } from '@jobhunter/user/persistence/interview-task-publisher';
import { SqliteInterviewTaskRetryCoordinator } from '@jobhunter/user/persistence/interview-task-retry-coordinator';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { rm, symlink, writeFile } from 'node:fs/promises';

/** 构造测试输入或执行断言的辅助逻辑。 */
class TestClock implements Clock {
  #value = 1_800_000_000_000;

  public now(): UtcInstant {
    return utcInstant(this.#value++);
  }

  /** 执行测试替身或时钟的操作。 */
  public advance(milliseconds: number): void {
    this.#value += milliseconds;
  }
}

/** 模拟暂存成功、事务提交失败，核对应用层补偿。 */
class FailFinalizeOnceResearchRepository extends SqliteInterviewResearchRepository {
  #shouldFail = true;

  public override replaceCandidates(
    input: Parameters<SqliteInterviewResearchRepository['replaceCandidates']>[0],
  ): ReturnType<SqliteInterviewResearchRepository['replaceCandidates']> {
    if (this.#shouldFail) {
      this.#shouldFail = false;
      return null;
    }
    return super.replaceCandidates(input);
  }
}

const brief: ExperienceResearchBrief = {
  ...researchBrief,
  targetRoles: ['后端工程师'],
  companies: ['示例科技'],
  locations: ['上海'],
  maxSources: 3,
  maxQuestionsPerSource: 3,
  allowedDomains: ['nowcoder.com'],
};

/** 构造测试输入或执行断言的辅助逻辑。 */
async function setup(options: { readonly failFinalizeOnce?: boolean } = {}): Promise<{
  readonly handle: SqliteDatabaseHandle;
  readonly repository: SqliteInterviewResearchRepository;
  readonly artifacts: SqliteArtifactStore;
  readonly clock: TestClock;
  readonly queue: SqliteTaskRepository;
  readonly tasks: TaskService;
  readonly service: ExperienceResearchService;
}> {
  const { handle, artifacts, ids } = await openUserFixture(0xa000);
  const repository = options.failFinalizeOnce
    ? new FailFinalizeOnceResearchRepository(handle.client)
    : new SqliteInterviewResearchRepository(handle.client);
  const clock = new TestClock();
  const registry = new HandlerRegistry();
  registry.register(createExperienceResearchTaskHandler({ unavailable: true }));
  const queue = new SqliteTaskRepository(handle.client);
  const tasks = new TaskService(
    { queue, clock, ids },
    registry,
    null,
    new SqliteInterviewTaskRetryCoordinator(handle.client, queue),
  );
  const taskPublisher = new SqliteInterviewTaskPublisher({
    client: handle.client,
    tasks,
    research: repository,
  });
  return {
    handle,
    repository,
    artifacts,
    clock,
    queue,
    tasks,
    service: new ExperienceResearchService({
      delivery: new NodeResearchDelivery(handle.dataRoot),
      repository,
      artifacts,
      clock,
      ids,
      tasks,
      taskPublisher,
    }),
  };
}

/** 构造测试输入或执行断言的辅助逻辑。 */
const actualFinalUrl =
  'https://www.nowcoder.com/feed/main/detail/84f8d10f0b994be6aeeea786b63070d9?sourceSSR=search&utm_source=jobhunter';
function researchBundle(generatedAt = '2026-08-30T08:00:00.000Z'): CommunityResearchBundle {
  const question = '如何定位一次线上慢查询？';
  return {
    schemaVersion: communityResearchSchemaVersion,
    requestFingerprint: contentHash({
      brief: researchRequestFingerprint(brief),
      promptHash: contentHash(renderCommunityResearchPrompt(brief, 'content-identity')),
    }),
    generatedAt,
    sources: [
      {
        url: actualFinalUrl,
        title: '面试经历一',
        publishedAt: null,
        retrievedAt: '2026-08-30T07:00:00.000Z',
      },
      {
        url: 'https://nowcoder.com/interviews/two',
        title: '面试经历二',
        publishedAt: '2026-08-01T00:00:00.000Z',
        retrievedAt: '2026-08-30T07:10:00.000Z',
      },
    ],
    experiences: [
      {
        company: '示例科技',
        role: '后端工程师',
        stage: '一面',
        occurredAt: null,
        sourceUrl: actualFinalUrl,
        questions: [
          {
            text: question,
            answerExcerpt: '原文提到先查执行计划。',
            topics: ['SQL'],
          },
        ],
      },
      {
        company: '示例科技',
        role: '后端工程师',
        stage: '二面',
        occurredAt: '2026-08-01',
        sourceUrl: 'https://nowcoder.com/interviews/two',
        questions: [
          {
            text: question,
            answerExcerpt: null,
            topics: ['数据库'],
          },
        ],
      },
    ],
    warnings: ['部分来源没有标注确切面试日期。'],
  };
}

/** 再开一个独立连接模拟另一进程，避免不同连接发出相同的测试 ID。 */
function otherConnection(dataRoot: string): ExperienceResearchService {
  const other = openSqliteDatabase({ dataRoot });
  onTestFinished(() => {
    other.close();
  });
  return new ExperienceResearchService({
    delivery: new NodeResearchDelivery(dataRoot),
    repository: new SqliteInterviewResearchRepository(other.client),
    artifacts: new SqliteArtifactStore(other.client, dataRoot),
    clock: new TestClock(),
    ids: sequentialIds(0xb000),
  });
}

/** 按生成时间构造可区分的交付版本。 */
function bundleBytes(generatedAt?: string): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(researchBundle(generatedAt)));
}

/** 仅读取研究交付文件，不包含无关附件。 */
function researchFileCount(handle: SqliteDatabaseHandle): unknown {
  return handle.client
    .prepare("SELECT count(*) FROM files WHERE kind = 'interview_research'")
    .pluck()
    .get();
}

/** 导入完成或撤销后均须释放占用。 */
function expectReleasedClaim(handle: SqliteDatabaseHandle, requestId: string): void {
  expect(
    handle.client
      .prepare(
        `SELECT bundle_import_token, bundle_import_claimed_at, bundle_import_file_id
    FROM (${researchTaskSelect}) WHERE id = ?`,
      )
      .get(requestId),
  ).toEqual({
    bundle_import_token: null,
    bundle_import_claimed_at: null,
    bundle_import_file_id: null,
  });
}

/** 首次导入失败时仅保留请求创建时的提示词和输出结构。 */
function expectCleanStaging(handle: SqliteDatabaseHandle, requestId: string): void {
  expect(researchFileCount(handle)).toBe(2);
  expect(handle.client.prepare('SELECT count(*) FROM entities').pluck().get()).toBe(2);
  expect(handle.client.prepare('SELECT count(*) FROM file_entity_mappings').pluck().get()).toBe(2);
  expectReleasedClaim(handle, requestId);
}

/** 多次导入只增加同一文件的版本，不产生孤立文件。 */
function expectVersionCount(
  handle: SqliteDatabaseHandle,
  fileId: string | null,
  versions: number,
): void {
  expect(
    handle.client
      .prepare('SELECT count(*) FROM file_entity_mappings WHERE file_id=?')
      .pluck()
      .get(fileId),
  ).toBe(versions);
  expect(researchFileCount(handle)).toBe(3);
}

/** 导入首个合成包，后续修订测试显式指定预期版本。 */
function importFirst(
  service: ExperienceResearchService,
  requestId: Parameters<ExperienceResearchService['importBundle']>[0]['requestId'],
): ReturnType<ExperienceResearchService['importBundle']> {
  return service.importBundle({ requestId, expectedRevision: 0, bytes: bundleBytes() });
}
describe('community interview research persistence', () => {
  it('checks the assigned local file idempotently and retains reviewed experiences after task cleanup', async () => {
    const { service, handle } = await setup();
    const created = await service.create(brief);
    const requestId = created.detail.request.id;
    expect(created.detail.outputPath).toMatch(/result\.json$/);
    await service.deliverResult(requestId, bundleBytes());
    const imported = await service.checkResult({ requestId, expectedRevision: 0 });
    const accepted = service.review({
      requestId,
      experienceId: imported.experiences[0]?.id ?? '',
      expectedRevision: imported.request.revision,
      decision: 'accept',
    });
    const replay = await service.checkResult({ requestId, expectedRevision: 0 });
    expect(replay.experiences).toEqual(accepted.experiences);
    expect(
      handle.client.prepare('SELECT status FROM tasks WHERE id=?').pluck().get(requestId),
    ).toBe('succeeded');
    handle.client.prepare('DELETE FROM tasks WHERE id=?').run(requestId);
    expect(service.listAccepted()).toHaveLength(1);
    expect(service.listAccepted()[0]?.experience.researchRequestId).toBeNull();
    expect(handle.client.pragma('foreign_key_check')).toEqual([]);
  });

  it('deduplicates concurrent creation without leaving extra prompt or schema files', async () => {
    const { handle, service } = await setup();
    const secondService = otherConnection(handle.dataRoot);
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        (index % 2 === 0 ? service : secondService).create(brief),
      ),
    );

    expect(new Set(results.map((result) => result.detail.request.id))).toHaveLength(1);
    expect(results.filter((result) => !result.deduplicated)).toHaveLength(1);
    expect(
      handle.client.prepare(`SELECT count(*) FROM (${researchTaskSelect})`).pluck().get(),
    ).toBe(1);
    expect(researchFileCount(handle)).toBe(2);
    expect(
      handle.client
        .prepare(
          `SELECT count(*) FROM file_entity_mappings mapping
             JOIN files file ON file.id = mapping.file_id
             WHERE file.kind = 'interview_research'`,
        )
        .pluck()
        .get(),
    ).toBe(2);
  });

  it('reads the prompt and schema versions frozen on the request', async () => {
    const { artifacts, clock, service } = await setup();
    const created = await service.create(brief);
    const frozenPrompt = await service.prompt(created.detail.request.id);
    const frozenSchema = await service.schema(created.detail.request.id);

    await artifacts.put({
      id: created.detail.request.promptFileId,
      kind: 'interview_research',
      mediaType: 'text/markdown; charset=utf-8',
      content: new TextEncoder().encode('future prompt renderer'),
      createdAt: clock.now(),
      logicalFile: 'new',
    });
    await artifacts.put({
      id: created.detail.request.schemaFileId,
      kind: 'interview_research',
      mediaType: 'application/schema+json',
      content: new TextEncoder().encode('{"type":"string"}'),
      createdAt: clock.now(),
      logicalFile: 'new',
    });

    expect(await service.prompt(created.detail.request.id)).toBe(frozenPrompt);
    expect(await service.schema(created.detail.request.id)).toEqual(frozenSchema);
  });

  it('fails closed when importing for an unsupported frozen schema version', async () => {
    const { handle, service } = await setup();
    const created = await service.create(brief);
    handle.client
      .prepare(
        `UPDATE tasks SET private_state=json_set(private_state,'$.research.schema_version',?) WHERE id=?`,
      )
      .run('community-experience-bundle/v-next', created.detail.request.id);

    await expect(importFirst(service, created.detail.request.id)).rejects.toThrow(/Bundle Schema/u);
  });

  it('serializes same-revision bundle imports before file persistence', async () => {
    const { handle, service } = await setup();
    const created = await service.create(brief);
    const secondService = otherConnection(handle.dataRoot);
    const attempts = await Promise.allSettled([
      importFirst(service, created.detail.request.id),
      secondService.importBundle({
        requestId: created.detail.request.id,
        expectedRevision: 0,
        bytes: bundleBytes('2026-08-30T08:01:00.000Z'),
      }),
    ]);

    expect(attempts.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejectedReasons = attempts.flatMap((result) =>
      result.status === 'rejected' ? [result.reason as unknown] : [],
    );
    expect(rejectedReasons).toHaveLength(1);
    expect(rejectedReasons[0]).toBeInstanceOf(ExperienceResearchConflictError);
    const detail = service.get(created.detail.request.id);
    expect(detail.request).toMatchObject({ revision: 1, bundleFileVersionNo: 1 });
    expectVersionCount(handle, detail.request.bundleFileId, 1);
    expectReleasedClaim(handle, detail.request.id);
  });

  it('compensates a failed finalize without retaining staging mappings or entities', async () => {
    const { handle, service } = await setup({ failFinalizeOnce: true });
    const created = await service.create(brief);

    await expect(importFirst(service, created.detail.request.id)).rejects.toBeInstanceOf(
      ExperienceResearchConflictError,
    );

    expectCleanStaging(handle, created.detail.request.id);
  });

  it('reclaims an expired claim and its staging artifact', async () => {
    const { handle, repository, artifacts, clock, service } = await setup();
    const created = await service.create(brief);
    const claimedAt = clock.now();
    const staleToken = 'stale-import-claim';
    const staleFileId = contentHash({ requestId: created.detail.request.id, staleToken });
    expect(
      repository.claimBundleImport({
        requestId: created.detail.request.id,
        expectedRevision: 0,
        claimToken: staleToken,
        stagingFileId: staleFileId,
        now: claimedAt,
        staleBefore: utcInstant(0),
      }),
    ).toBe(true);
    await artifacts.put({
      id: staleFileId,
      kind: 'interview_research',
      mediaType: 'application/json',
      content: bundleBytes(),
      createdAt: claimedAt,
      logicalFile: 'new',
    });
    clock.advance(5 * 60 * 1_000 + 1);

    const imported = await importFirst(service, created.detail.request.id);

    expect(imported.request).toMatchObject({ revision: 1, bundleFileVersionNo: 1 });
    expect(
      handle.client.prepare('SELECT count(*) FROM files WHERE id = ?').pluck().get(staleFileId),
    ).toBe(0);
    expect(
      handle.client
        .prepare('SELECT count(*) FROM file_entity_mappings WHERE file_id = ?')
        .pluck()
        .get(staleFileId),
    ).toBe(0);
    expect(handle.client.prepare('SELECT count(*) FROM entities').pluck().get()).toBe(3);
  });

  it('commits the fifth distinct bundle but rejects a sixth before staging it', async () => {
    const { handle, service } = await setup();
    let detail = (await service.create(brief)).detail;
    for (let version = 1; version <= 5; version += 1) {
      detail = await service.importBundle({
        requestId: detail.request.id,
        expectedRevision: detail.request.revision,
        bytes: bundleBytes(`2026-08-30T08:0${String(version)}:00.000Z`),
      });
      expect(detail.request.bundleFileVersionNo).toBe(version);
    }

    await expect(
      service.importBundle({
        requestId: detail.request.id,
        expectedRevision: detail.request.revision,
        bytes: bundleBytes('2026-08-30T08:06:00.000Z'),
      }),
    ).rejects.toBeInstanceOf(ExperienceResearchConflictError);
    expectVersionCount(handle, detail.request.bundleFileId, 5);
  });

  it('validates bundles and preserves accepted history across revisions', async () => {
    const { handle, service } = await setup();
    const created = await service.create(brief);
    const requestId = created.detail.request.id;
    expect(created).toMatchObject({ deduplicated: false, detail: { request: { revision: 0 } } });
    const value = researchBundle();
    for (const invalid of [
      { ...value, requestFingerprint: '0'.repeat(64) },
      {
        ...value,
        sources: [{ ...value.sources[0], title: '实时网页搜索不可用' }],
        experiences: [
          {
            ...value.experiences[0],
            questions: [{ text: '未能检索到可核验的公开面经', answerExcerpt: null, topics: [] }],
          },
        ],
        warnings: ['当前环境无法进行联网检索。'],
      },
    ]) {
      await expect(
        service.importBundle({
          requestId,
          expectedRevision: 0,
          bytes: Buffer.from(JSON.stringify(invalid)),
        }),
      ).rejects.toBeInstanceOf(ExperienceResearchBundleError);
      expect(service.get(requestId).experiences).toHaveLength(0);
      expect(researchFileCount(handle)).toBe(2);
    }
    const imported = await importFirst(service, created.detail.request.id);
    expect(imported.request).toMatchObject({
      state: 'needs_review',
      revision: 1,
      bundleFileVersionNo: 1,
    });
    expect(imported.experiences).toHaveLength(2);
    expect(imported.experiences.map((item) => item.sourceUrl)).toContain(actualFinalUrl);
    expect(
      handle.client
        .prepare('SELECT source_url FROM interview_experiences WHERE research_task_id = ?')
        .pluck()
        .all(requestId),
    ).toContain(actualFinalUrl);
    expect(imported.questions).toHaveLength(2);
    expect(imported.warnings).toEqual(['部分来源没有标注确切面试日期。']);
    expect(
      imported.occurrenceCounts[communityQuestionFingerprint('如何定位一次线上慢查询？')],
    ).toBe(2);
    expect(
      handle.client
        .prepare('SELECT question, answer, answer_excerpt FROM interview_question_entries LIMIT 1')
        .get(),
    ).toMatchObject({
      question: '如何定位一次线上慢查询？',
      answer: null,
      answer_excerpt: '原文提到先查执行计划。',
    });

    const reimported = await service.importBundle({
      requestId: created.detail.request.id,
      expectedRevision: 1,
      bytes: bundleBytes('2026-08-30T09:00:00.000Z'),
    });
    expect(reimported.request).toMatchObject({ revision: 2, bundleFileVersionNo: 2 });
    expect(
      handle.client
        .prepare('SELECT count(*) FROM file_entity_mappings WHERE file_id = ?')
        .pluck()
        .get(reimported.request.bundleFileId),
    ).toBe(2);

    const first = reimported.experiences[0];
    const second = reimported.experiences[1];
    if (!first || !second) throw new Error('Expected two research candidates.');
    const oneReviewed = service.review({
      requestId: reimported.request.id,
      experienceId: first.id,
      expectedRevision: 2,
      decision: 'accept',
    });
    expect(oneReviewed.request).toMatchObject({ state: 'needs_review', revision: 3 });
    const completed = service.review({
      requestId: reimported.request.id,
      experienceId: second.id,
      expectedRevision: 3,
      decision: 'accept',
    });
    expect(completed.request).toMatchObject({ state: 'completed', revision: 4 });

    const accepted = service.listAccepted();
    expect(accepted).toHaveLength(2);
    expect(service.listAccepted({ company: '示例科技' })).toHaveLength(2);
    expect(service.listAccepted({ role: '后端工程师', stage: '一面' })).toMatchObject([
      { experience: { stage: '一面' } },
    ]);
    expect(service.listAccepted({ stage: '终面' })).toHaveLength(0);
    expect(() => service.listAccepted({ company: '   ' })).toThrow(TypeError);
    expect(
      accepted.every(
        (item) =>
          item.occurrenceCounts[communityQuestionFingerprint('如何定位一次线上慢查询？')] === 2,
      ),
    ).toBe(true);
    await expect(
      service.importBundle({
        requestId: completed.request.id,
        expectedRevision: 4,
        bytes: bundleBytes(),
      }),
    ).rejects.toBeInstanceOf(ExperienceResearchConflictError);
    expect(() =>
      service.enqueueExecution({
        requestId: completed.request.id,
        executorKey: 'codex-local',
        idempotencyToken: 'accepted-request-must-fork',
      }),
    ).toThrow(ExperienceResearchConflictError);

    const nextGeneration = await service.create(brief);
    const nextReplay = await service.create(brief);
    expect(nextGeneration).toMatchObject({ deduplicated: false });
    expect(nextGeneration.detail.request.id).not.toBe(completed.request.id);
    expect(nextGeneration.detail.request.requestFingerprint).not.toBe(
      completed.request.requestFingerprint,
    );
    expect(nextReplay).toMatchObject({
      deduplicated: true,
      detail: { request: { id: nextGeneration.detail.request.id } },
    });
  });

  it.each(['replace', 're-enqueue'])(
    'allows %s after all candidates are rejected',
    async (mode) => {
      const { service, tasks } = await setup();
      const created = await service.create(brief);
      const imported = await importFirst(service, created.detail.request.id);
      let detail = imported;
      for (const experience of imported.experiences) {
        detail = service.review({
          requestId: imported.request.id,
          experienceId: experience.id,
          expectedRevision: detail.request.revision,
          decision: 'reject',
        });
      }

      expect(detail.request).toMatchObject({
        state: 'completed',
        revision: 3,
        bundleFileVersionNo: 1,
      });
      if (mode === 'replace') {
        const replacement = await service.importBundle({
          requestId: detail.request.id,
          expectedRevision: detail.request.revision,
          bytes: bundleBytes('2026-08-30T10:00:00.000Z'),
        });
        expect(replacement.request).toMatchObject({
          state: 'needs_review',
          revision: 4,
          bundleFileVersionNo: 2,
        });
        expect(replacement.experiences.map((item) => item.reviewStatus)).toEqual([
          'needs_review',
          'needs_review',
        ]);
        return;
      }
      const execution = service.enqueueExecution({
        requestId: detail.request.id,
        executorKey: 'codex-local',
        idempotencyToken: 'all-rejected-research-retry',
      });
      expect(execution).toMatchObject({ deduplicated: false, task: { status: 'pending' } });
      expect(service.get(detail.request.id).request).toMatchObject({
        state: 'ready',
        revision: detail.request.revision,
        currentTaskId: execution.task.id,
      });
      expect(service.listRequests()).toMatchObject([
        {
          request: { id: detail.request.id },
          currentTask: { id: execution.task.id, status: 'pending' },
        },
      ]);

      expect(tasks.cancel(execution.task.id)).toMatchObject({
        kind: 'cancelled',
        task: { status: 'cancelled' },
      });
      expect(service.listRequests()[0]?.currentTask).toMatchObject({ status: 'cancelled' });
    },
  );

  it('keeps one task link through duplicate publication and manual retry', async () => {
    const { handle, service, repository, queue, tasks, clock } = await setup();
    const created = await service.create(brief);
    const command = {
      requestId: created.detail.request.id,
      executorKey: 'codex-local' as const,
      idempotencyToken: 'same-research-publication',
    };

    const first = service.enqueueExecution(command);
    const replay = service.enqueueExecution(command);

    expect(first).toMatchObject({ deduplicated: false, task: { status: 'pending' } });
    expect(replay).toMatchObject({ deduplicated: true, task: { id: first.task.id } });
    expect(service.get(created.detail.request.id).request.currentTaskId).toBe(first.task.id);
    expect(handle.client.prepare('SELECT count(*) FROM tasks').pluck().get()).toBe(2);
    const failed = first.task;
    queue.claim({
      taskType: failed.taskType,
      workerId: 'worker-a',
      now: clock.now(),
      leaseDurationMsFor: () => 120_000,
    });
    queue.fail({
      taskId: failed.id,
      workerId: 'worker-a',
      finishedAt: clock.now(),
      category: 'permanent',
      summary: 'fixture failure',
    });

    const retry = tasks.retryFailed(failed.id, 'manual-research-retry');

    expect(retry).toMatchObject({ kind: 'enqueued', task: { id: failed.id } });
    expect(repository.getRequest(created.detail.request.id)?.request.currentTaskId).toBe(
      retry.task.id,
    );
    expect(service.listRequests()[0]?.currentTask).toMatchObject({
      id: retry.task.id,
      status: 'pending',
    });
  });

  it.each(['before claim', 'before finalize'])(
    'cancelling %s leaves no staged bundle',
    async (timing) => {
      const { handle, artifacts, service, queue, clock, tasks } = await setup();
      const requestId = (await service.create(brief)).detail.request.id;
      const { task } = service.enqueueExecution({
        requestId,
        executorKey: 'codex-local',
        idempotencyToken: 'cancel-import',
      });
      const running = queue.claim({
        taskType: task.taskType,
        workerId: 'research-cancel-test',
        now: clock.now(),
        leaseDurationMsFor: () => 20 * 60_000,
      });
      expect(running?.id).toBe(task.id);
      const cancel = (): void => {
        expect(tasks.cancel(task.id)).toMatchObject({ kind: 'cancel_requested' });
      };
      if (timing === 'before claim') cancel();
      else {
        // 仅拦截文件写入完成的时刻，其余补偿操作仍由真实仓储执行。
        const put = artifacts.put.bind(artifacts);
        vi.spyOn(artifacts, 'put').mockImplementation(async (input) => {
          const saved = await put(input);
          if (input.name?.endsWith('-bundle-pending.json')) cancel();
          return saved;
        });
      }
      await expect(
        service.importBundle({
          requestId,
          expectedRevision: 0,
          taskId: task.id,
          bytes: bundleBytes(),
        }),
      ).rejects.toBeInstanceOf(ExperienceResearchConflictError);
      expect(service.get(requestId)).toMatchObject({
        request: { state: 'ready', revision: 0, bundleFileId: null, bundleFileVersionNo: null },
        experiences: [],
      });
      expectCleanStaging(handle, requestId);
    },
  );
  it.each(['configured-model', 'codex-local', 'claude-local'] as const)(
    'routes the %s executor result through the same validated bundle importer',
    async (executorKey) => {
      const { repository, service, queue, clock } = await setup();
      const created = await service.create(brief);
      const execution = service.enqueueExecution({
        requestId: created.detail.request.id,
        executorKey,
        idempotencyToken: `handler-research-execution-${executorKey}`,
      });
      const running = queue.claim({
        taskType: 'interview.experience-research.execute',
        workerId: 'research-handler-test',
        now: clock.now(),
        leaseDurationMsFor: () => 20 * 60_000,
      });
      expect(running?.id).toBe(execution.task.id);
      let receivedPrompt = '';
      let executionCalls = 0;
      const executor: ExternalResearchExecutor = {
        key: executorKey,
        version: 'fixture-v1',
        capabilitySummary: {
          liveWebSearch: executorKey !== 'configured-model',
          browserTools: [],
          sandbox:
            executorKey === 'configured-model'
              ? 'isolated-evidence-model-api'
              : 'web-search-only-local-process',
        },
        execute(input) {
          executionCalls += 1;
          receivedPrompt = input.prompt;
          expect(input.requestId).toBe(created.detail.request.id);
          expect(input).not.toHaveProperty('promptVersion');
          expect(input.maximumOutputBytes).toBe(2 * 1024 * 1024);
          expect(input.outputSchema).toMatchObject({ type: 'object' });
          expect(input.collectionPlan).toMatchObject({
            priorityQueryCount: 1,
            relevanceTerms: ['后端工程师', '后端'],
            maximumSources: brief.maxSources,
          });
          expect(input.collectionPlan.queries[0]).toContain('site:nowcoder.com');
          expect(input.browserPolicy).toMatchObject({
            allowedDomains: brief.allowedDomains,
            maximumSearches: 3,
            maximumPages: 6,
            maximumReadCalls: 6,
            maximumTotalCharacters: 120000,
          });
          return Promise.resolve({
            bundleText: JSON.stringify(researchBundle()),
            externalSessionId: 'fixture-session',
            diagnosticSummary: null,
          });
        },
      };
      const unusedExecutor: ExternalResearchExecutor = {
        ...executor,
        key: executorKey === 'configured-model' ? 'codex-local' : 'configured-model',
        execute() {
          throw new Error('Handler selected the wrong research executor fixture.');
        },
      };
      const registry = new HandlerRegistry();
      registry.register(
        createExperienceResearchTaskHandler({
          repository,
          service,
          executors: [unusedExecutor, executor],
        }),
      );
      const execute = (): ReturnType<typeof registry.execute> =>
        registry.execute(
          'interview.experience-research.execute',
          {
            taskId: execution.task.id,
            signal: new AbortController().signal,
            clock,
            logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
            services: {},
          },
          {
            requestId: created.detail.request.id,
            requestFingerprint: created.detail.request.requestFingerprint,
            expectedRevision: 0,
            executorKey,
          },
        );
      const output = await execute();
      const replay = await execute();
      expect(replay).toMatchObject({ candidateCount: 2, bundleFileVersionNo: 1 });
      expect(executionCalls).toBe(1);
      expect(receivedPrompt).toContain(created.detail.request.requestFingerprint);
      expect(output).toMatchObject({
        requestId: created.detail.request.id,
        bundleFileVersionNo: 1,
        candidateCount: 2,
        externalSessionId: 'fixture-session',
      });
      expect(service.get(created.detail.request.id)).toMatchObject({
        request: { state: 'needs_review', revision: 1 },
        experiences: [{ reviewStatus: 'needs_review' }, { reviewStatus: 'needs_review' }],
      });
    },
  );
});

/** 使用真实文件系统验证交付边界，不调用外部模型。 */
it('publishes bounded result files atomically and rejects symlinks, directories and oversize data', async () => {
  const { handle } = await openUserFixture(1);
  const root = handle.dataRoot;
  const id = '018f0000-0000-7000-8000-00000000d001';
  const delivery = new NodeResearchDelivery(root);
  await delivery.write(id, Buffer.from('{"ok":true}'));
  expect(Buffer.from(await delivery.read(id)).toString()).toBe('{"ok":true}');
  expect(() => delivery.location('../outside')).toThrow();
  await expect(delivery.write(id, Buffer.alloc(2 * 1024 * 1024 + 1))).rejects.toThrow();
  await rm(delivery.location(id));
  const outside = path.join(root, 'outside.json');
  await writeFile(outside, '{}');
  // Windows 使用不要求管理员权限的 junction 检验链接/非普通文件边界，不跳过安全断言。
  await symlink(
    process.platform === 'win32' ? root : outside,
    delivery.location(id),
    process.platform === 'win32' ? 'junction' : 'file',
  );
  await expect(delivery.read(id)).rejects.toThrow();
  await rm(path.dirname(delivery.location(id)), { recursive: true });
  await symlink(
    root,
    path.dirname(delivery.location(id)),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  await expect(delivery.read(id)).rejects.toThrow();
});
