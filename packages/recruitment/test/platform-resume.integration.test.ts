import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import {
  HandlerRegistry,
  RetryPolicy,
  ScheduleService,
  TaskService,
  WorkerEngine,
} from '@jobhunter/common/tasks';
import { SqlitePlatformRepository } from '@jobhunter/recruitment/persistence/platform-repository';
import {
  createPlatformTaskHandler,
  PlatformBrowsingService,
} from '@jobhunter/recruitment/platform-application/platforms';
import { WebPlatformService } from '@jobhunter/recruitment/platform-application/web-platforms';
import { PlatformError, type PlatformJobDetail } from '@jobhunter/recruitment/platform-contracts';
import { recordPlatformRequest } from '../src/platform/application/platform-requests.js';

/** 用可重排的两轮列表模拟官网，其余队列、事务、查询、详情缓存和恢复均使用真实实现。 */
it('后续轮次遇到验证后重启，显式恢复至原终点，复用稳定职位并补齐新移入的职位', async () => {
  const root = await createTemporaryDataRoot('platform-resume-');
  const db = openSqliteDatabase({ dataRoot: root.path });
  const repository = new SqlitePlatformRepository(db.client, 'liepin');
  const queue = new SqliteTaskRepository(db.client);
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
    expect(db.client.prepare('SELECT count(*) FROM jobs').pluck().get()).toBe(6);
  } finally {
    await worker.shutdown();
    service.close();
    db.close();
    await root.cleanup();
  }
});
