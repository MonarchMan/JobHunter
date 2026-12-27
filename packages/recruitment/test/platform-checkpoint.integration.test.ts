import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished, vi } from 'vitest';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { SqlitePlatformRepository } from '@jobhunter/recruitment/persistence/platform-repository';

import {
  PlatformBrowsingService,
  createPlatformTaskHandler,
} from '@jobhunter/recruitment/platform-application/platforms';
import { WebPlatformService } from '@jobhunter/recruitment/platform-application/web-platforms';
import {
  TaskService,
  HandlerRegistry,
  RetryPolicy,
  ScheduleService,
  WorkerEngine,
} from '@jobhunter/common/tasks';
import { PlatformError, type PlatformJobDetail } from '@jobhunter/recruitment/platform-contracts';
import { SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { recordPlatformRequest } from '../src/platform/application/platform-requests.js';

/** 每个恢复场景持有独立的任务表，服务退出后统一清理。 */
async function taskDatabase(): Promise<ReturnType<typeof openSqliteDatabase>['client']> {
  const root = await createTemporaryDataRoot('platform-checkpoint-');
  const db = openSqliteDatabase({ dataRoot: root.path });
  onTestFinished(async () => {
    db.close();
    await root.cleanup();
  });
  return db.client;
}

const now = Date.UTC(2026, 3, 10);
const checkpoint = {
  scopeHash: 'b'.repeat(64),
  startedAt: now,
  batchOffset: 3,
  batchLimit: 10,
  completedBatches: 2,
  keywordBatches: [5, 2],
};
const acquire = { action: 'acquire', profileSearch: true, generation: null };

/** 在独立数据库中模拟资料获取中断、Worker 换代和新的显式恢复任务。 */
async function fixture(): Promise<{
  client: ReturnType<typeof openSqliteDatabase>['client'];
  repository: SqlitePlatformRepository;
  source: string;
  active: string;
}> {
  const client = await taskDatabase();
  const source = randomUUID();
  const active = randomUUID();
  const insert = client.prepare(
    `INSERT INTO tasks(id,task_type,private_state,status,idempotency_key,available_at,created_at,lease_expires_at)
     VALUES (?,'platform.liepin',?,'running',?,0,?,?)`,
  );
  const initial = new SqlitePlatformRepository(client, 'liepin');
  const generation = initial.reset(now);
  insert.run(source, JSON.stringify(acquire), source, now, now + 100);
  initial.recordProgress(
    source,
    generation,
    {
      stage: 'detail',
      processed: 12,
      total: 30,
      saved: 12,
      skipped: 0,
      failure: { category: 'access_blocked', businessCode: null, reason: 'verification_required' },
      checkpoint,
    },
    now,
  );
  client.prepare("UPDATE tasks SET status='failed' WHERE id=?").run(source);
  const repository = new SqlitePlatformRepository(client, 'liepin');
  const restore = {
    ...acquire,
    generation: repository.reset(now + 1),
    reconnect: true,
    resumeFromTaskId: source,
  };
  insert.run(active, JSON.stringify(restore), active, now + 10, now + 100);
  return { client, repository, source, active };
}

it('Worker 换代后仅可从本平台最近失败或取消的资料搜索读取原断点', async () => {
  const { repository, client, source, active } = await fixture();
  expect(repository.readCheckpoint(source, active)).toEqual(checkpoint);
  expect(repository.readCheckpoint(active, active)).toBeNull();
  expect(repository.readCheckpoint(randomUUID(), active)).toBeNull();
  expect(new SqlitePlatformRepository(client, 'boss').readCheckpoint(source, active)).toBeNull();
  for (const status of ['pending', 'running', 'succeeded', 'cancelled']) {
    client.prepare('UPDATE tasks SET status=? WHERE id=?').run(status, source);
    expect(repository.readCheckpoint(source, active)).toEqual(
      status === 'cancelled' ? checkpoint : null,
    );
  }
});

it('同平台的新操作会取代历史断点，其他平台的任务互不影响', async () => {
  const { repository, client, source, active } = await fixture();
  const newer = randomUUID();
  client
    .prepare(
      `INSERT INTO tasks(id, task_type, private_state, status, idempotency_key, available_at, created_at)
       VALUES (?, 'platform.boss', ?, 'succeeded', ?, 0, ?)`,
    )
    .run(newer, JSON.stringify({ action: 'disconnect', generation: 1 }), newer, now + 5);
  expect(repository.readCheckpoint(source, active)).toEqual(checkpoint);
  client.prepare("UPDATE tasks SET task_type='platform.liepin' WHERE id=?").run(newer);
  for (const status of ['pending', 'running', 'succeeded', 'cancelled', 'failed']) {
    client.prepare('UPDATE tasks SET status=? WHERE id=?').run(status, newer);
    expect(repository.readCheckpoint(source, active)).toBeNull();
    expect(repository.readCheckpoint(newer, active)).toBeNull();
  }
});

it('同一毫秒内创建的任务按任务页的 ID 升序决定唯一的最近断点', async () => {
  const { repository, client, source, active } = await fixture();
  const first = '018f0000-0000-7000-8300-000000000001';
  const second = '018f0000-0000-7000-8300-000000000002';
  for (const id of [second, first]) {
    client
      .prepare(
        `INSERT INTO tasks(id,task_type,private_state,public_state,status,idempotency_key,available_at,created_at)
         SELECT ?,task_type,private_state,public_state,status,?,0,? FROM tasks WHERE id=?`,
      )
      .run(id, id, now + 1, source);
  }
  expect(repository.readCheckpoint(first, active)).toEqual(checkpoint);
  expect(repository.readCheckpoint(second, active)).toBeNull();
});

it('拒绝错误平台、等待中、已请求取消、计划或内部任务发起的恢复', async () => {
  const { repository, client, source, active } = await fixture();
  expect(repository.readCheckpoint(source, randomUUID())).toBeNull();
  const update = client.prepare(
    `UPDATE tasks SET task_type=?, status=?, cancel_requested_at=?, idempotency_key=?,
       parent_task_id=? WHERE id=?`,
  );
  for (const fields of [
    ['platform.zhilian', 'running', null, active, null],
    ['platform.liepin', 'pending', null, active, null],
    ['platform.liepin', 'running', now, active, null],
    ['platform.liepin', 'running', null, 'schedule:example:1', null],
    ['platform.liepin', 'running', null, active, source],
  ]) {
    update.run(...fields, active);
    expect(repository.readCheckpoint(source, active)).toBeNull();
  }
});

it('历史任务必须是人工资料获取，并按对应平台契约复核负载', async () => {
  const { repository, client, source, active } = await fixture();
  for (const command of [
    { action: 'next', generation: 1 },
    { action: 'connect', profileSearch: true },
    { action: 'acquire', generation: 1 },
    { ...acquire, search: { keyword: '示例' } },
    { ...acquire, targetId: 'tab' },
    { ...acquire, resumeFromTaskId: randomUUID() },
    { ...acquire, unexpected: true },
  ]) {
    client
      .prepare('UPDATE tasks SET private_state=? WHERE id=?')
      .run(JSON.stringify(command), source);
    expect(repository.readCheckpoint(source, active)).toBeNull();
  }
  client
    .prepare('UPDATE tasks SET private_state=?,parent_task_id=? WHERE id=?')
    .run(JSON.stringify(acquire), active, source);
  expect(repository.readCheckpoint(source, active)).toBeNull();
  client
    .prepare("UPDATE tasks SET parent_task_id=NULL,idempotency_key='schedule:example:1' WHERE id=?")
    .run(source);
  expect(repository.readCheckpoint(source, active)).toBeNull();
});

it('缺失、损坏、携带额外字段或批次位置矛盾的断点一律不可恢复', async () => {
  const { repository, client, source, active } = await fixture();
  const update = client.prepare('UPDATE tasks SET public_state=? WHERE id=?');
  for (const value of [
    undefined,
    null,
    JSON.stringify(checkpoint),
    { ...checkpoint, scopeHash: 'unknown' },
    { ...checkpoint, batchLimit: 21 },
    { ...checkpoint, keywordBatches: [3, 2] },
    { ...checkpoint, cursor: 'private' },
  ]) {
    update.run(JSON.stringify({ progress: { checkpoint: value } }), source);
    expect(repository.readCheckpoint(source, active)).toBeNull();
  }
  update.run('{', source);
  expect(repository.readCheckpoint(source, active)).toBeNull();
});

it('BOSS 恢复观察进度持久化并通过 Web 白名单投影', async () => {
  const client = await taskDatabase();
  const repository = new SqlitePlatformRepository(client, 'boss');
  const generation = repository.reset(1000);
  const ids = new SystemIdGenerator();
  const taskId = ids.generate();
  client
    .prepare(
      `INSERT INTO tasks(id,task_type,private_state,status,idempotency_key,available_at,created_at,lease_expires_at)
      VALUES (?,'platform.boss',?,'running',?,0,0,10000)`,
    )
    .run(taskId, JSON.stringify({ action: 'next', generation }), randomUUID());
  const tasks = new TaskService(
    { queue: new SqliteTaskRepository(client), clock: { now: () => utcInstant(1000) }, ids },
    new HandlerRegistry(),
  );
  const web = new WebPlatformService(repository, tasks, 'boss');
  // 额外的已结束任务不得挤掉运行中任务，也不能将私有字段投影到页面。
  client
    .prepare(
      `INSERT INTO tasks(id,task_type,private_state,status,idempotency_key,available_at,created_at)
         VALUES (?,'platform.boss','{}','succeeded',?,0,1)`,
    )
    .run(ids.generate(), randomUUID());
  // 1、等待中的任务仍为 running；检查次数和恢复次数独立保存。
  repository.recordProgress(
    taskId,
    generation,
    {
      stage: 'detail',
      total: 12,
      processed: 4,
      saved: 4,
      skipped: 3,
      resumeCount: 0,
      recovery: { state: 'waiting_context', checks: 2 },
      currentExternalJobId: 'synthetic-job',
      failure: null,
    },
    1000,
  );
  expect(web.snapshot().task).toMatchObject({
    status: 'running',
    progress: {
      saved: 4,
      resumeCount: 0,
      recovery: { state: 'waiting_context', checks: 2 },
    },
  });
  const progress = web.snapshot().task?.progress;
  if (!progress) throw new Error('Missing progress');
  repository.recordProgress(taskId, generation, progress, 1001);
  expect(client.prepare('SELECT changes()').pluck().get()).toBe(0);
  repository.recordProgress(taskId, generation, { ...progress, processed: 5 }, 1002);
  expect(client.prepare('SELECT changes()').pluck().get()).toBe(1);
});

it.each(['succeeded', 'failed', 'cancelled'] as const)(
  '整批 %s 保留已提交进度，Web仅展示白名单，旧代次和跨平台不能覆写',
  async (status) => {
    const client = await taskDatabase();
    const repository = new SqlitePlatformRepository(client, 'liepin');
    const save = repository.save.bind(repository);
    const saved = vi.spyOn(repository, 'save').mockImplementation((...args) => {
      const id = save(...args);
      // 1、直接在事务提交后、应用下一步之前核验检查点与计数原子更新。
      const result: unknown = JSON.parse(
        String(client.prepare('SELECT public_state FROM tasks WHERE id=?').pluck().get(args[2])),
      );
      const expectedSaved = args[0].externalJobId === 'a:2' ? 2 : 1;
      expect(result).toMatchObject({
        progress: { saved: expectedSaved, processed: expectedSaved },
      });
      expect(result).not.toHaveProperty('progress.currentExternalJobId');
      return id;
    });
    const ids = new SystemIdGenerator();
    const taskId = ids.generate();
    const controller = new AbortController();
    const candidate = (id: string): PlatformJobDetail => ({
      externalJobId: id,
      externalCompanyId: 'company',
      title: id === 'a:2' ? '电池工艺工程师' : '开发工程师',
      company: '测试公司',
      city: id === 'a:2' ? '  ' : '上海',
      salary: '',
      experience: '',
      education: '',
      sourceUrl: `https://www.liepin.com/${id.replace(':', '/')}.shtml`,
      description: '参与软件开发和测试，完整的职位描述。',
      ...(id === 'job:1' ? { publishedAt: Date.parse('2026-10-20T05:16:41Z') } : {}),
    });
    const service = new PlatformBrowsingService(
      {
        connect: () =>
          Promise.resolve({
            disconnect: () => undefined,
            readNext: () =>
              Promise.resolve({
                candidates: [candidate('job:1'), candidate('a:2')],
                hasMore: true,
                skippedMissingCompanyId: 3,
              }),
            readDetail: (id) => {
              if (id === 'a:2' && status !== 'succeeded') {
                // 1、第一条职位和统计必须已原子提交，无需等待整批结束。
                expect(
                  JSON.parse(
                    String(
                      client
                        .prepare('SELECT public_state FROM tasks WHERE id=?')
                        .pluck()
                        .get(taskId),
                    ),
                  ),
                ).toMatchObject({ progress: { saved: 1, processed: 1 } });
                if (status === 'cancelled') controller.abort();
                else {
                  const error = new PlatformError('parse_changed', 123, 'detail_identity');
                  error.message = 'cookie=secret';
                  throw error;
                }
              }
              return Promise.resolve(candidate(id));
            },
          }),
      },
      repository,
      () => 1000,
    );
    try {
      await service.execute(
        { action: 'connect', portFile: '/fixture/DevToolsActivePort', targetId: 'private' },
        'connect',
        controller.signal,
      );
      client
        .prepare(
          `INSERT INTO tasks(id,task_type,private_state,status,idempotency_key,available_at,created_at,lease_expires_at)
      VALUES (?,'platform.liepin',?,'running',?,0,0,10000)`,
        )
        .run(taskId, JSON.stringify({ action: 'next', generation: 1 }), randomUUID());
      const execution = service.execute(
        { action: 'next', generation: 1 },
        taskId,
        controller.signal,
      );
      if (status === 'succeeded') {
        await expect(execution).resolves.toMatchObject({ savedCount: 2 });
        expect(repository.verifyObservedBatch(taskId, 2)).toBe(true);
        expect(saved).toHaveBeenCalledTimes(2);
        expect(
          client
            .prepare("SELECT job_family, job_subfamily FROM jobs WHERE external_job_id='a:2'")
            .get(),
        ).toEqual({ job_family: '工艺', job_subfamily: '电芯工艺' });
        expect(
          client.prepare('SELECT published_at FROM jobs ORDER BY external_job_id').pluck().all(),
        ).toEqual([null, Date.parse('2026-10-20T05:16:41Z')]);
        expect(
          client
            .prepare("SELECT locations_json FROM jobs WHERE external_job_id='a:2'")
            .pluck()
            .get(),
        ).toBe('[]');
        return;
      }
      await expect(execution).rejects.toThrow();
      client
        .prepare('UPDATE tasks SET status=?,error_summary=? WHERE id=?')
        .run(status, 'cookie=secret', taskId);
      const tasks = new TaskService(
        { queue: new SqliteTaskRepository(client), clock: { now: () => utcInstant(1000) }, ids },
        new HandlerRegistry(),
      );
      const web = new WebPlatformService(repository, tasks, 'liepin');
      const snapshot = web.snapshot();
      expect(snapshot.task?.progress).toMatchObject({
        total: 2,
        saved: 1,
        processed: 1,
        skipped: 3,
        stage: 'detail',
        currentExternalJobId: 'a:2',
        failure: { category: status === 'cancelled' ? 'cancelled' : 'parse_changed' },
      });
      expect(snapshot.task?.error).not.toContain('请检查 Chrome 登录');
      expect(JSON.stringify(snapshot)).not.toMatch(/secret|private|cookie/);
      expect(client.prepare('SELECT count(*) FROM jobs').pluck().get()).toBe(1);
      expect(saved).toHaveBeenCalledTimes(1);
      const progress = snapshot.task?.progress;
      if (!progress) throw new Error('Missing progress');
      // 2、过期代次及另一 provider 均不能覆盖统计；换代后只作历史诊断。
      new SqlitePlatformRepository(client, 'boss').recordProgress(
        taskId,
        1,
        { ...progress, saved: 99 },
        1000,
      );
      repository.reset(1001);
      repository.recordProgress(taskId, 1, { ...progress, saved: 99 }, 1001);
      expect(web.snapshot().task).toMatchObject({
        historical: true,
        progress: { saved: 1, processed: 1 },
      });
      expect(web.snapshot().batch).toBeNull();
      expect(
        JSON.parse(
          String(client.prepare('SELECT public_state FROM tasks WHERE id=?').pluck().get(taskId)),
        ),
      ).toMatchObject({ progress: { saved: 1 } });
    } finally {
      service.close();
    }
  },
);

/** 用可重排的两轮列表模拟官网，其余队列、事务、查询、详情缓存和恢复均使用真实实现。 */
it('后续轮次遇到验证后重启，显式恢复至原终点，复用稳定职位并补齐新移入的职位', async () => {
  const client = await taskDatabase();
  const repository = new SqlitePlatformRepository(client, 'liepin');
  const queue = new SqliteTaskRepository(client);
  const registry = new HandlerRegistry();
  let now = Date.now() - 1000;
  const clock = { now: () => utcInstant(now) };
  const dependencies = { queue, clock, ids: new SystemIdGenerator() };
  let profileVersionId = 'profile';
  const profiles = { plan: () => ({ profileVersionId, keywords: ['算法工程师'] }) };
  const details: string[] = [];
  const lists: number[] = [];
  const detail = (id: string): PlatformJobDetail => ({
    externalJobId: id,
    externalCompanyId: 'company',
    title: '算法工程师',
    company: '示例公司',
    city: '上海',
    salary: '面议',
    experience: '',
    education: '',
    sourceUrl: 'https://www.liepin.com/job/' + id.slice(4) + '.shtml',
    description: '完整职位正文。',
  });
  let verified = false;
  const service = new PlatformBrowsingService(
    {
      connect: () => {
        let page = 0;
        return Promise.resolve({
          disconnect: () => undefined,
          detailEvidence: (id) => ({ internalId: id.slice(4) }),
          readNext: () => {
            // 1、首次第 4 页中断。恢复后第 1 页移入新职位，第 4 页顺序交换。
            const pages = verified ? [[6, 1], [2], [3], [5, 4], [7]] : [[1], [2], [3], [4, 5]];
            const row = pages[page++];
            if (!row) throw new Error('意外读取了额外页面');
            recordPlatformRequest('list');
            lists.push(page);
            return Promise.resolve({
              candidates: row.map((id) => {
                const { description, ...candidate } = detail('job:' + String(id));
                void description;
                return candidate;
              }),
              hasMore: true,
            });
          },
          readDetail: (id) => {
            recordPlatformRequest('detail');
            details.push(id);
            if (!verified && id === 'job:5')
              throw new PlatformError('access_blocked', null, 'verification_required', {
                verificationMethod: 'sms',
              });
            return Promise.resolve(detail(id));
          },
        });
      },
    },
    repository,
    () => now,
    profiles,
    2,
  );
  registry.register(createPlatformTaskHandler('liepin', service));
  const tasks = new TaskService(dependencies, registry);
  const web = new WebPlatformService(repository, tasks, 'liepin', profiles, () => true, 2);
  const worker = new WorkerEngine({
    queue,
    registry,
    clock,
    retryPolicy: new RetryPolicy({ next: () => 0.5 }),
    scheduleService: new ScheduleService(dependencies, registry),
    options: { workerId: 'resume-test' },
  });
  /** 每次发布一个显式获取，断点入口只传递历史任务 ID。 */
  const run = async (resumeFromTaskId?: string): Promise<string> => {
    now += 10;
    const task = web.mutate({
      idempotencyToken: randomUUID(),
      command: {
        action: 'acquire',
        generation: repository.generation(),
        profileSearch: true,
        ...(resumeFromTaskId ? { resumeFromTaskId, reconnect: true } : {}),
      },
    });
    expect(await worker.runOnce('platform.liepin')).toBe(true);
    return task.taskId;
  };
  try {
    await run();
    const source = await run();
    // 新窗口先按原速率翻过已完成的两页，不重复读取这两页的详情。
    expect(lists).toEqual([1, 2, 1, 2, 3, 4]);
    expect(details).toEqual(['job:1', 'job:2', 'job:3', 'job:4', 'job:5']);
    expect(await worker.runOnce('platform.liepin')).toBe(false);
    expect(web.snapshot().task).toMatchObject({
      status: 'failed',
      progress: {
        saved: 2,
        currentExternalJobId: 'job:5',
        replayedBatches: 2,
        requests: { list: 4, detail: 3 },
      },
    });
    expect(JSON.stringify(web.snapshot())).not.toContain('scopeHash');
    // 2、清空所有内存和连接代次，检查页面重读、资料和配置变化均不会发起网络操作。
    service.initialize();
    const resume = web.snapshot().resume;
    expect(resume).toEqual({
      taskId: source,
      batchNumber: 2,
      batchLimit: 2,
      restriction: 'access_blocked',
    });
    profileVersionId = 'changed';
    expect(web.snapshot().resume).toBeUndefined();
    profileVersionId = 'profile';
    const changed = new WebPlatformService(repository, tasks, 'liepin', profiles, () => true, 3);
    expect(changed.snapshot().resume).toBeUndefined();
    expect(lists).toHaveLength(6);
    // 3、原轮起点为两批，重读到第 4 页即停止。前一失败批中已入库的第 4 条也能复用。
    verified = true;
    details.length = 0;
    const restored = await run(source);
    expect(web.snapshot().task).toMatchObject({
      status: 'succeeded',
      progress: {
        batchNumber: 2,
        batchLimit: 2,
        replayedBatches: 3,
        reused: 4,
        saved: 6,
        requests: { list: 4, detail: 2 },
      },
    });
    expect(web.snapshot().batch?.resumedFromTaskId).toBe(source);
    expect(web.snapshot().resume).toBeUndefined();
    expect(lists).toEqual([1, 2, 1, 2, 3, 4, 1, 2, 3, 4]);
    expect(details).toEqual(['job:6', 'job:5']);
    expect(repository.verifyObservedBatch(restored, 6)).toBe(true);
    expect(client.prepare('SELECT count(*) FROM jobs').pluck().get()).toBe(6);
  } finally {
    await worker.shutdown();
    service.close();
  }
});
