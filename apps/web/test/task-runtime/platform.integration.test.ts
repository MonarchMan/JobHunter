import { cleanupParticipants } from '../../src/server/maintenance-participants.js';
import { SqliteCleanupRepository } from '@jobhunter/common/persistence/cleanup';
import { scanTaskProjection } from '@jobhunter/recruitment/persistence/scan-task-sql';
import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import {
  PlatformBrowsingService,
  createPlatformTaskHandler,
} from '@jobhunter/recruitment/platform-application/platforms';
import { HandlerRegistry, TaskService } from '@jobhunter/common/tasks';
import { WebPlatformService } from '@jobhunter/recruitment/platform-application/web-platforms';
import { SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import {
  PlatformError,
  platformDefinitions,
  type PlatformProviderKey,
} from '@jobhunter/recruitment/platform-contracts';
import { SqlitePlatformRepository } from '@jobhunter/recruitment/persistence/platform-repository';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';

import { testDatabase } from '../fixtures/database.js';
import type { PlatformJobDetail } from '@jobhunter/recruitment/platform-contracts';
it('isolates four providers with identical external IDs, task keys and generations', async () => {
  const db = await testDatabase();
  const ids = new SystemIdGenerator();
  const services: PlatformBrowsingService[] = [];
  try {
    const registry = new HandlerRegistry();
    const tasks = new TaskService(
      { queue: new SqliteTaskRepository(db.client), clock: { now: () => utcInstant(1000) }, ids },
      registry,
    );
    const token = randomUUID();
    const rows: {
      key: PlatformProviderKey;
      repository: SqlitePlatformRepository;
      service: PlatformBrowsingService;
      jobId: string;
      taskId: string;
      disconnect: ReturnType<typeof vi.fn>;
      detail: PlatformJobDetail;
      web: WebPlatformService;
    }[] = [];
    // 1、四个真实仓储／任务域共享数据库，但连接器为离线替身。
    for (const key of Object.keys(platformDefinitions) as PlatformProviderKey[]) {
      const repository = new SqlitePlatformRepository(db.client, key);
      const detail = {
        externalJobId: 'same-job',
        externalCompanyId: 'same-brand',
        company: '同名公司',
        title: '测试工程师',
        city: '上海',
        salary: '',
        experience: '',
        education: '',
        sourceUrl: `${platformDefinitions[key].baseUrl}/fixture`,
        description: '这是测试职位正文。',
      };
      const disconnect = vi.fn();
      const service = new PlatformBrowsingService(
        {
          connect: () =>
            Promise.resolve({
              disconnect,
              readNext: () =>
                key === 'boss'
                  ? Promise.reject(new PlatformError('access_blocked', 37))
                  : Promise.resolve({ candidates: [detail], hasMore: true }),
              readDetail: () => Promise.resolve(detail),
            }),
        },
        repository,
        () => 1000,
      );
      services.push(service);
      registry.register(createPlatformTaskHandler(key, service));
      const web = new WebPlatformService(repository, tasks, key);
      // 同时指定关键词与标签必须在任务写入前失败，同一令牌仍能提交合法命令。
      expect(() =>
        web.mutate({
          command: { action: 'connect', targetId: key, search: { keyword: '工程师' } },
          idempotencyToken: token,
        }),
      ).toThrow('个人资料、关键词和指定标签只能选择一种');
      expect(web.snapshot().task).toBeNull();
      const mutation = {
        command: {
          action: 'connect' as const,
          portFile: '/fixture',
          targetId: key,
          ...(key === 'liepin' ? { acquisitionMode: 'http' as const } : {}),
        },
        idempotencyToken: token,
      };
      const taskId = web.mutate(mutation).taskId;
      expect(web.mutate(mutation)).toMatchObject({ taskId, kind: 'idempotent' });
      expect(web.snapshot().task?.id).toBe(taskId);
      const signal = new AbortController().signal;
      const connection = await service.execute(mutation.command, taskId, signal);
      expect(connection.generation).toBe(1);
      await expect(
        service.execute({ action: 'next', generation: 2 }, taskId, signal),
      ).rejects.toThrow();
      expect(disconnect).not.toHaveBeenCalled();
      db.client
        .prepare("UPDATE tasks SET status='running',lease_expires_at=10000 WHERE id=?")
        .run(taskId);
      const command = { action: 'detail', generation: 1, externalJobId: 'same-job' } as const;
      const saved = await service.execute(command, taskId, signal);
      if (!saved.jobId) throw new Error('Missing saved job');
      expect((await service.execute(command, taskId, signal)).jobId).toBe(saved.jobId);
      db.client
        .prepare("UPDATE tasks SET status='succeeded',private_state=?,public_state=? WHERE id=?")
        .run(JSON.stringify(command), JSON.stringify(saved), taskId);
      rows.push({ key, repository, service, jobId: saved.jobId, taskId, disconnect, web, detail });
    }
    expect(new Set(rows.map((row) => row.jobId)).size).toBe(4);
    for (const row of rows) {
      expect(row.web.snapshot().task?.id).toBe(row.taskId);
      expect(row.web.snapshot()).not.toHaveProperty('saved');
    }
    expect(db.client.prepare('SELECT count(DISTINCT company_id) FROM jobs').pluck().get()).toBe(4);
    expect(
      db.client.prepare('SELECT count(DISTINCT concurrency_key) FROM tasks').pluck().get(),
    ).toBe(4);
    expect(db.client.prepare(`SELECT count(*) FROM jobs`).pluck().get()).toBe(4);
    expect(db.client.prepare(`SELECT count(*) FROM ${scanTaskProjection}`).pluck().get()).toBe(0);
    expect(db.client.prepare('SELECT sum(missing_count) FROM jobs').pluck().get()).toBe(0);
    expect(
      db.client
        .prepare('SELECT count(*) FROM jobs WHERE last_interacted_at IS NOT NULL')
        .pluck()
        .get(),
    ).toBe(0);
    const [boss, zhilian] = rows;
    if (!boss || !zhilian) throw new Error('Missing provider');
    // 2、即使另一个平台任务持有有效租约，也不得借它写入当前来源。
    db.client.prepare("UPDATE tasks SET status='running' WHERE id=?").run(boss.taskId);
    expect(() => zhilian.repository.save(zhilian.detail, 1, boss.taskId, 1000)).toThrow();
    expect(() => boss.repository.save(boss.detail, 1, boss.taskId, 20000)).toThrow();
    db.client.prepare('UPDATE tasks SET cancel_requested_at=1 WHERE id=?').run(boss.taskId);
    expect(() => boss.repository.save(boss.detail, 1, boss.taskId, 1000)).toThrow();
    db.client.prepare('UPDATE tasks SET cancel_requested_at=NULL WHERE id=?').run(boss.taskId);
    expect(
      db.client
        .prepare(
          'SELECT count(*) FROM job_observations WHERE task_id IS NULL AND platform_task_id IS NOT NULL',
        )
        .pluck()
        .get(),
    ).toBe(rows.length);
    const { participants, references } = cleanupParticipants(db.client);
    expect(
      new SqliteCleanupRepository(db.client, participants, references).listCandidates({
        observationsBefore: utcInstant(20000),
        sourceDetailsBefore: utcInstant(20000),
        agentRunsBefore: utcInstant(20000),
      }),
    ).toEqual([]);

    // 3、失败、断开和重启初始化只影响本平台。
    const signal = new AbortController().signal;
    await expect(
      boss.service.execute({ action: 'next', generation: 1 }, boss.taskId, signal),
    ).rejects.toMatchObject({ category: 'access_blocked' });
    expect(zhilian.repository.snapshot()).toMatchObject({ generation: 1, status: 'available' });
    await boss.service.execute({ action: 'disconnect', generation: 1 }, boss.taskId, signal);
    boss.service.initialize();
    expect(zhilian.disconnect).not.toHaveBeenCalled();
    db.client.prepare("UPDATE tasks SET status='running' WHERE id=?").run(zhilian.taskId);
    expect(
      (await zhilian.service.execute({ action: 'next', generation: 1 }, zhilian.taskId, signal))
        .candidates,
    ).toHaveLength(1);
    expect(zhilian.repository.snapshot()?.generation).toBe(1);
    expect(db.client.pragma('foreign_key_check')).toEqual([]);
    const history = vi.spyOn(tasks, 'list');
    expect(JSON.stringify(zhilian.web.snapshot())).not.toContain('/fixture');
    expect(history).not.toHaveBeenCalled();
  } finally {
    services.forEach((service) => {
      service.close();
    });
  }
});
