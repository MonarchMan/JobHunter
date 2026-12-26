import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished } from 'vitest';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { SqlitePlatformRepository } from '@jobhunter/recruitment/persistence/platform-repository';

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
  const root = await createTemporaryDataRoot('platform-checkpoint-');
  const db = openSqliteDatabase({ dataRoot: root.path });
  onTestFinished(async () => {
    db.close();
    await root.cleanup();
  });
  const { client } = db;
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
