import { assertExamples } from '../../../scripts/test/examples.js';
import { expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PlatformBrowsingService } from '@jobhunter/recruitment/platform-application/platforms';
import { WebPlatformService } from '@jobhunter/recruitment/platform-application/web-platforms';
import { TaskService, HandlerRegistry } from '@jobhunter/common/tasks';
import { PlatformError, type PlatformJobDetail } from '@jobhunter/recruitment/platform-contracts';
import { SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { SqlitePlatformRepository } from '@jobhunter/recruitment/persistence/platform-repository';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';

it('BOSS 恢复观察进度持久化并通过 Web 白名单投影', async () => {
  const root = await createTemporaryDataRoot('boss-recovery-progress-');
  const db = openSqliteDatabase({ dataRoot: root.path });
  try {
    const repository = new SqlitePlatformRepository(db.client, 'boss');
    const generation = repository.reset(1000);
    const ids = new SystemIdGenerator();
    const taskId = ids.generate();
    db.client
      .prepare(
        `INSERT INTO tasks(id,task_type,private_state,status,idempotency_key,available_at,created_at,lease_expires_at)
      VALUES (?,'platform.boss',?,'running',?,0,0,10000)`,
      )
      .run(taskId, JSON.stringify({ action: 'next', generation }), randomUUID());
    const tasks = new TaskService(
      { queue: new SqliteTaskRepository(db.client), clock: { now: () => utcInstant(1000) }, ids },
      new HandlerRegistry(),
    );
    const web = new WebPlatformService(repository, tasks, 'boss');
    // 额外的已结束任务不得挤掉运行中任务，也不能将私有字段投影到页面。
    db.client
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
    expect(db.client.prepare('SELECT changes()').pluck().get()).toBe(0);
    repository.recordProgress(taskId, generation, { ...progress, processed: 5 }, 1002);
    expect(db.client.prepare('SELECT changes()').pluck().get()).toBe(1);
  } finally {
    db.close();
    await root.cleanup();
  }
});

assertExamples(['succeeded', 'failed', 'cancelled'] as const)(
  '整批 %s 保留已提交进度，Web仅展示白名单，旧代次和跨平台不能覆写',
  async (status) => {
    const root = await createTemporaryDataRoot('platform-progress-');
    const db = openSqliteDatabase({ dataRoot: root.path });
    const repository = new SqlitePlatformRepository(db.client, 'liepin');
    const save = repository.save.bind(repository);
    const saved = vi.spyOn(repository, 'save').mockImplementation((...args) => {
      const id = save(...args);
      // 1、直接在事务提交后、应用下一步之前核验检查点与计数原子更新。
      const result: unknown = JSON.parse(
        String(db.client.prepare('SELECT public_state FROM tasks WHERE id=?').pluck().get(args[2])),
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
                      db.client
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
      db.client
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
          db.client
            .prepare("SELECT job_family, job_subfamily FROM jobs WHERE external_job_id='a:2'")
            .get(),
        ).toEqual({ job_family: '工艺', job_subfamily: '电芯工艺' });
        expect(
          db.client.prepare('SELECT published_at FROM jobs ORDER BY external_job_id').pluck().all(),
        ).toEqual([null, Date.parse('2026-10-20T05:16:41Z')]);
        expect(
          db.client
            .prepare("SELECT locations_json FROM jobs WHERE external_job_id='a:2'")
            .pluck()
            .get(),
        ).toBe('[]');
        return;
      }
      await expect(execution).rejects.toThrow();
      db.client
        .prepare('UPDATE tasks SET status=?,error_summary=? WHERE id=?')
        .run(status, 'cookie=secret', taskId);
      const tasks = new TaskService(
        { queue: new SqliteTaskRepository(db.client), clock: { now: () => utcInstant(1000) }, ids },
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
      expect(db.client.prepare('SELECT count(*) FROM jobs').pluck().get()).toBe(1);
      expect(saved).toHaveBeenCalledTimes(1);
      const progress = snapshot.task?.progress;
      if (!progress) throw new Error('Missing progress');
      // 2、过期代次及另一 provider 均不能覆盖统计；换代后只作历史诊断。
      new SqlitePlatformRepository(db.client, 'boss').recordProgress(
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
          String(
            db.client.prepare('SELECT public_state FROM tasks WHERE id=?').pluck().get(taskId),
          ),
        ),
      ).toMatchObject({ progress: { saved: 1 } });
    } finally {
      service.close();
      db.close();
      await root.cleanup();
    }
  },
);
