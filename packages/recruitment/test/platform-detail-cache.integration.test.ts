import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished, vi } from 'vitest';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { SqlitePlatformRepository } from '@jobhunter/recruitment/persistence/platform-repository';
import {
  observePlatformMetrics,
  type PlatformMetric,
} from '../src/platform/application/platform-metrics.js';
import type {
  PlatformCandidate,
  PlatformDetailEvidence,
  PlatformProviderKey,
} from '@jobhunter/recruitment/platform-contracts';

const now = Date.UTC(2026, 3, 10);
const hour = 60 * 60_000;
const candidate: PlatformCandidate = {
  externalJobId: 'job:123',
  externalCompanyId: '42',
  title: '研发工程师',
  company: '示例公司',
  city: '上海',
  salary: '15-20K',
  experience: '1-3 年',
  education: '本科',
  sourceUrl: 'https://www.liepin.com/job/123.shtml',
};
const detail = {
  ...candidate,
  description: '负责研发、测试及上线维护，参与系统方案设计和实施。',
  publishedAt: now - hour,
};
const evidence = { internalId: '987654321' };

/** 每个场景独立建库，模拟不同运行中的任务，进度由正式事务写入。 */
async function fixture(provider: PlatformProviderKey = 'liepin'): Promise<{
  client: ReturnType<typeof openSqliteDatabase>['client'];
  repository: SqlitePlatformRepository;
  generation: number;
  task: () => string;
  cache: () => unknown;
}> {
  const root = await createTemporaryDataRoot('platform-detail-cache-');
  const db = openSqliteDatabase({ dataRoot: root.path });
  onTestFinished(async () => {
    db.close();
    await root.cleanup();
  });
  const { client } = db;
  const repository = new SqlitePlatformRepository(client, provider);
  const generation = repository.reset(now);
  const task = (): string => {
    const id = randomUUID();
    client
      .prepare(
        `INSERT INTO tasks(id,task_type,private_state,status,idempotency_key,available_at,created_at,lease_expires_at)
         VALUES (?,?,'{}','running',?,0,0,?)`,
      )
      .run(id, `platform.${provider}`, id, now + 100 * hour);
    repository.recordProgress(
      id,
      generation,
      {
        stage: 'detail',
        total: 1,
        processed: 0,
        saved: 0,
        skipped: 0,
        currentExternalJobId: candidate.externalJobId,
        detailStartedAt: now,
        failure: null,
      },
      now,
    );
    return id;
  };
  const cache = (): unknown =>
    client.prepare('SELECT detail_json, fetched_at FROM source_job_details').get();
  return { client, repository, generation, task, cache };
}

it('跨任务复用仅增加观察、保存与复用进度，发布时间不延长 6 小时有效期', async () => {
  const { client, repository, generation, task, cache } = await fixture();
  const jobId = repository.save(detail, generation, task(), now, candidate, evidence);
  const revisionId = client.prepare('SELECT content_id FROM jobs').pluck().get();
  const expectedCache = { detail_json: JSON.stringify({ revisionId }), fetched_at: now };
  expect(cache()).toEqual(expectedCache);
  // 1、模拟另一实例接手，不能依赖上次进程的内存、会话和账号凭据。
  const next = new SqlitePlatformRepository(client, 'liepin');
  const taskId = task();
  const observedAt = now + 6 * hour - 1;
  expect(next.reuseDetail(candidate, evidence, generation, taskId, observedAt)).toBe(true);
  expect(next.verifyObservedBatch(taskId, 1)).toBe(true);
  expect(client.prepare('SELECT id,content_id,last_seen_at FROM jobs').all()).toEqual([
    { id: jobId, content_id: revisionId, last_seen_at: observedAt },
  ]);
  const state: unknown = JSON.parse(
    String(client.prepare('SELECT public_state FROM tasks WHERE id=?').pluck().get(taskId)),
  );
  expect(state).toMatchObject({ progress: { processed: 1, saved: 1, reused: 1 } });
  expect(state).not.toHaveProperty('progress.currentExternalJobId');
  expect(state).not.toHaveProperty('progress.detailStartedAt');
  expect(cache()).toEqual(expectedCache);
  // 2、恰好到期重新获取。即使正文相同也刷新证据时间，沿用原修订。
  const refreshId = task();
  const expiresAt = now + 6 * hour;
  expect(next.reuseDetail(candidate, evidence, generation, refreshId, expiresAt)).toBe(false);
  expect(cache()).toBeUndefined();
  expect(next.verifyObservedBatch(refreshId, 0)).toBe(true);
  next.save(detail, generation, refreshId, expiresAt, candidate, evidence);
  expect(cache()).toEqual({ ...expectedCache, fetched_at: expiresAt });
});

it('复用未命中仅记录固定原因，成功命中不产生额外诊断', async () => {
  const { client, repository, generation, task } = await fixture();
  const samples: PlatformMetric[] = [];
  const reuse = (
    at: number,
    info: PlatformDetailEvidence = evidence,
  ): ReturnType<SqlitePlatformRepository['reuseDetail']> =>
    repository.reuseDetail(candidate, info, generation, task(), at);
  await observePlatformMetrics(
    (sample) => samples.push(sample),
    () => {
      expect(reuse(now, {})).toBe(false);
      expect(reuse(now)).toBe(false);
      repository.save(detail, generation, task(), now, candidate, evidence);
      expect(reuse(now)).toBe(true);
      expect(reuse(now + 6 * hour)).toBe(false);
      repository.save(detail, generation, task(), now, candidate, evidence);
      client.exec("UPDATE jobs SET description='  '");
      expect(reuse(now)).toBe(false);
      return Promise.resolve();
    },
  );
  expect(samples).toEqual([
    { key: 'cacheMiss', reason: 'identity' },
    { key: 'cacheMiss', reason: 'unmatched' },
    { key: 'cacheMiss', reason: 'expired' },
    { key: 'cacheMiss', reason: 'incomplete' },
  ]);
});

it('可靠修改时间未变可复用至 36 小时，修改时间变化、过期、时钟回退均失效', async () => {
  const { repository, generation, task, cache } = await fixture('boss');
  const updated = { updatedAt: now - hour };
  const save = (): string => repository.save(detail, generation, task(), now, candidate, updated);
  const reuse = (
    at: number,
    info: PlatformDetailEvidence = updated,
  ): ReturnType<SqlitePlatformRepository['reuseDetail']> =>
    repository.reuseDetail(candidate, info, generation, task(), at);
  save();
  expect(reuse(now + 36 * hour - 1)).toBe(true);
  expect(reuse(now + 36 * hour)).toBe(false);
  save();
  expect(reuse(now + 1, { updatedAt: now })).toBe(false);
  save();
  expect(reuse(now - 1)).toBe(false);
  expect(cache()).toBeUndefined();
});

it('猎聘逐项核对公开卡片和内部编号，未成功刷新前不能回退使用旧证据', async () => {
  const { repository, generation, task, cache } = await fixture();
  const changes: [Partial<PlatformCandidate>, PlatformDetailEvidence][] = [
    [{ externalCompanyId: '' }, evidence],
    [{ externalCompanyId: '43' }, evidence],
    [{ title: '开发工程师' }, evidence],
    [{ company: '其他公司' }, evidence],
    [{ city: '北京' }, evidence],
    [{ salary: '25-30K' }, evidence],
    [{ experience: '3-5 年' }, evidence],
    [{ education: '硕士' }, evidence],
    [{ sourceUrl: 'https://www.liepin.com/a/123.shtml' }, evidence],
    [{}, {}],
    [{}, { internalId: '123456' }],
    [{}, { ...evidence, inline: true }],
  ];
  for (const [fields, info] of changes) {
    repository.save(detail, generation, task(), now, candidate, evidence);
    const card = { ...candidate, ...fields };
    expect(repository.reuseDetail(card, info, generation, task(), now)).toBe(false);
    expect(cache()).toBeUndefined();
    expect(repository.reuseDetail(candidate, evidence, generation, task(), now)).toBe(false);
  }
});

it('猎聘缺公司编号的列表仅凭已核实的同一条详情复用，不延长 6 小时时效', async () => {
  const { client, repository, generation, task, cache } = await fixture();
  const card = { ...candidate, externalCompanyId: '' };
  const verified = { ...detail, companyVerifiedFromDetail: true as const };
  // 1、旧记录没有核验标记，不能只因为历史职位能找到公司就推定已核实。
  repository.save(detail, generation, task(), now, card, evidence);
  expect(repository.reuseDetail(card, evidence, generation, task(), now)).toBe(false);
  repository.save(verified, generation, task(), now, card, evidence);
  const revisionId = client.prepare('SELECT content_id FROM jobs').pluck().get();
  const expected = {
    detail_json: JSON.stringify({ externalCompanyId: '42', revisionId }),
    fetched_at: now,
  };
  expect(cache()).toEqual(expected);
  // 2、重建仓储后仍核对正式修订，并把核实过的公司编号交回应用层以便跨页去重。
  const next = new SqlitePlatformRepository(client, 'liepin');
  const id = task();
  expect(next.reuseDetail(card, evidence, generation, id, now + 6 * hour - 1)).toEqual({
    externalCompanyId: '42',
  });
  expect(next.verifyObservedBatch(id, 1)).toBe(true);
  expect(cache()).toEqual(expected);
  expect(next.reuseDetail(card, evidence, generation, task(), now + 6 * hour)).toBe(false);
  expect(cache()).toBeUndefined();
});

it('猎聘缺公司编号时拒绝列表、内部编号、已核实公司映射或修订证据的变化', async () => {
  const { client, repository, generation, task, cache } = await fixture();
  const card = { ...candidate, externalCompanyId: '' };
  const verified = { ...detail, companyVerifiedFromDetail: true as const };
  repository.save(verified, generation, task(), now, card, evidence);
  for (const [fields, info, sql] of [
    [{ company: '同名分公司' }, evidence, ''],
    [{ externalCompanyId: '42' }, evidence, ''],
    [{ sourceUrl: 'https://www.liepin.com/a/123.shtml' }, evidence, ''],
    [{}, { internalId: '12345' }, ''],
    [{}, evidence, "UPDATE company_external_identities SET external_company_id='43'"],
    [{}, evidence, "UPDATE source_job_details SET detail_json='{'"],
    [
      {},
      evidence,
      "UPDATE source_job_details SET detail_json=json_remove(detail_json,'$.externalCompanyId')",
    ],
    [
      {},
      evidence,
      "UPDATE source_job_details SET detail_json=json_set(detail_json,'$.revisionId','other')",
    ],
  ] as const) {
    client.exec('SAVEPOINT changed');
    if (sql) client.exec(sql);
    expect(repository.reuseDetail({ ...card, ...fields }, info, generation, task(), now)).toBe(
      false,
    );
    expect(cache()).toBeUndefined();
    client.exec('ROLLBACK TO changed; RELEASE changed');
  }
});

it('保存和复用共用预编译语句，只有状态变化才改写平台连接', async () => {
  const { client, repository, generation, task } = await fixture();
  const prepare = vi.spyOn(client, 'prepare');
  const updatedAt = (): unknown =>
    client.prepare('SELECT updated_at FROM platform_connections').pluck().get();
  repository.save(detail, generation, task(), now, candidate, evidence);
  expect(repository.reuseDetail(candidate, evidence, generation, task(), now + 1)).toBe(true);
  repository.save(detail, generation, task(), now + 2, candidate, evidence);
  expect(updatedAt()).toBe(now);
  repository.setStatus(generation, 'disconnected', now + 3);
  expect(updatedAt()).toBe(now + 3);
  repository.setStatus(generation - 1, 'connected', now + 4);
  expect(updatedAt()).toBe(now + 3);
  const statements = prepare.mock.calls.map(([sql]) => sql);
  expect(statements.filter((sql) => sql.startsWith('UPDATE platform_connections'))).toHaveLength(1);
  expect(statements.filter((sql) => sql.startsWith('UPDATE tasks SET public_state='))).toHaveLength(
    2,
  );
  prepare.mockRestore();
});

it('正式职位失效、公司映射丢失、修订变化或正文缺失时不复用', async () => {
  const { client, repository, generation, task, cache } = await fixture();
  repository.save(detail, generation, task(), now, candidate, evidence);
  for (const sql of [
    "UPDATE jobs SET status='stale', missing_count=1",
    "UPDATE jobs SET description='  '",
    'DELETE FROM company_external_identities',
    "UPDATE source_job_details SET detail_json='{}'",
    "UPDATE source_job_details SET adapter_version='other'",
  ]) {
    client.exec('SAVEPOINT invalidation');
    client.exec(sql);
    expect(repository.reuseDetail(candidate, evidence, generation, task(), now)).toBe(false);
    expect(cache()).toBeUndefined();
    client.exec('ROLLBACK TO invalidation; RELEASE invalidation');
  }
});

it('强制刷新立即失效，单条保存、无公司编号或内部编号、内联正文都不留下证据', async () => {
  const { repository, generation, task, cache } = await fixture();
  repository.save(detail, generation, task(), now, candidate, evidence);
  repository.invalidateDetail(candidate.externalJobId, generation, task(), now);
  expect(cache()).toBeUndefined();
  repository.save(detail, generation, task(), now);
  expect(cache()).toBeUndefined();
  repository.save(detail, generation, task(), now, candidate, {});
  expect(cache()).toBeUndefined();
  const missing = { ...candidate, externalCompanyId: '' };
  repository.save(detail, generation, task(), now, missing, evidence);
  expect(cache()).toBeUndefined();
  repository.save(detail, generation, task(), now, candidate, { ...evidence, inline: true });
  expect(cache()).toBeUndefined();
  const job51 = await fixture('51job');
  job51.repository.save(detail, job51.generation, job51.task(), now, candidate, {});
  expect(job51.cache()).toBeUndefined();
});

it('取消、过期或连接换代的任务不能复用、更新或清空证据', async () => {
  const { repository, client, generation, task, cache } = await fixture();
  repository.save(detail, generation, task(), now, candidate, evidence);
  const original = cache();
  const assertRejected = (id: string): void => {
    const reason = 'Platform task is no longer writable.';
    expect(() => repository.reuseDetail(candidate, evidence, generation, id, now)).toThrow(reason);
    expect(() => {
      repository.invalidateDetail(candidate.externalJobId, generation, id, now);
    }).toThrow(reason);
    expect(() => repository.save(detail, generation, id, now)).toThrow(reason);
    expect(cache()).toEqual(original);
    expect(repository.verifyObservedBatch(id, 0)).toBe(true);
  };
  const cancelled = task();
  client.prepare('UPDATE tasks SET cancel_requested_at=? WHERE id=?').run(now, cancelled);
  assertRejected(cancelled);
  const expired = task();
  client.prepare('UPDATE tasks SET lease_expires_at=? WHERE id=?').run(now, expired);
  assertRejected(expired);
  const obsolete = task();
  repository.reset(now);
  assertRejected(obsolete);
});

it('复用进度写入失败时回滚本次观察和最后发现时间', async () => {
  const { client, repository, generation, task, cache } = await fixture();
  repository.save(detail, generation, task(), now, candidate, evidence);
  const before = cache();
  const taskId = task();
  // 在观察与计数之间注入失败，验证网络重试或任务恢复不会读到半条提交。
  client.exec(`CREATE TEMP TRIGGER fail_progress BEFORE UPDATE OF public_state ON tasks
    BEGIN SELECT RAISE(ABORT, 'progress failed'); END`);
  expect(() => repository.reuseDetail(candidate, evidence, generation, taskId, now + 1)).toThrow(
    'progress failed',
  );
  expect(repository.verifyObservedBatch(taskId, 0)).toBe(true);
  expect(client.prepare('SELECT last_seen_at FROM jobs').pluck().get()).toBe(now);
  expect(cache()).toEqual(before);
});
