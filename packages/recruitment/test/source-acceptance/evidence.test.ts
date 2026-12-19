import { contentHash } from '@jobhunter/common/domain';
import { SqliteRuntimeReferenceReader } from '@jobhunter/common/persistence/runtime-reference-reader';
import {
  createTaskRuntime,
  type TaskApplication,
  type TaskRuntimeContext,
} from '@jobhunter/common/task-runtime';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { physicalSourceCatalog } from '../../src/sources/catalog/industry-package.js';
import { composeSourceRuntime } from '../../src/sources/catalog/runtime.js';
import { createRecruitmentTasks } from '../../src/tasks/index.js';
import { fixtureIndustry } from '../fixtures/industry-packages.js';
import { inspectRound } from './evidence.js';

const composition = composeSourceRuntime([fixtureIndustry('evidence', 72)]);
const [first] = physicalSourceCatalog(composition.catalog);
if (!first) throw new Error('缺少合成验收来源。');
const target = first;
const sourceId = target.source.id;
let ctx: TaskRuntimeContext;
let worker: TaskApplication;
let taskId: string;

/** 每轮以全新任务检查本次观察，复用之前写入的职位。 */
async function sync(): Promise<string> {
  const { task } = ctx.tasks.enqueue({
    taskType: 'source.sync',
    payload: { sourceId, trigger: 'manual' },
    idempotencyKey: ctx.ids.generate(),
  });
  await worker.engine.runOnce('source.sync');
  return task.id;
}

/** 用正式任务保存基线，每个用例仅改变隔离库中正在核对的证据。 */
beforeEach(async ({ onTestFinished }) => {
  const root = await createTemporaryDataRoot('jh-evidence-');
  onTestFinished(() => root.cleanup());
  worker = createTaskRuntime({ dataRoot: root.path, periodicEnabled: false }, [
    (context) => {
      ctx = context;
      return createRecruitmentTasks(context, {
        sourceComposition: composition,
        references: [new SqliteRuntimeReferenceReader(context.database.client)],
        jobIntakePolicy: {
          isReady: () => true,
          accepts: () => true,
          allowedJobFamilies: () => [],
        },
        searchProvider: { plan: () => ({ profileVersionId: 'unused', keywords: [] }) },
      });
    },
  ]);
  onTestFinished(() => worker.close());
  taskId = await sync();
});

describe('逐轮同步证据（IND-018）', () => {
  it('重复发现只产生一份身份和观察，缺失保护不否定完整覆盖', () => {
    const evidence = inspectRound(ctx, target, taskId);
    expect(evidence.summary).toMatchObject({
      taskId,
      stats: { discovered: 2, created: 1, unchanged: 1 },
      absenceReliable: false,
      stored: 1,
      observed: 1,
      changes: null,
      details: [],
    });
    expect(JSON.stringify(evidence.summary)).not.toContain('job-1');
    expect(() => inspectRound(ctx, target, taskId, evidence)).toThrow(/同一个任务/);
  });

  it('旧职位缺正文仍计观察，空列表保留历史，重新出现必须复用身份', async () => {
    const firstRound = inspectRound(ctx, target, taskId);
    const { adapter } = composition.registry.resolve(target.source.adapterKey, {});
    const discover = vi.spyOn(adapter, 'discover');
    try {
      discover.mockImplementationOnce(async function* () {
        await Promise.resolve();
        yield {
          type: 'job',
          job: {
            externalJobId: 'job-1',
            sourceUrl: 'https://careers.example.com/jobs/job-1',
            raw: {},
            skip: { reason: 'missing_official_body', recruitmentCategory: 'internship' },
          },
        };
        yield {
          type: 'complete',
          coverage: 'complete',
          cursor: null,
          pages: 1,
          discoveredCount: 1,
        };
      });
      const skipped = inspectRound(ctx, target, await sync(), firstRound);
      expect(skipped.summary).toMatchObject({
        stats: { skippedMissingOfficialBody: 1, created: 0 },
        changes: { retained: 1 },
      });
      discover.mockImplementationOnce(async function* () {
        await Promise.resolve();
        yield {
          type: 'complete',
          coverage: 'complete',
          cursor: null,
          pages: 1,
          discoveredCount: 0,
        };
      });
      const empty = inspectRound(ctx, target, await sync(), skipped);
      expect(empty.summary).toMatchObject({ observed: 0, stored: 1, changes: { missing: 1 } });
      const next = await sync();
      const restored = inspectRound(ctx, target, next, empty);
      expect(restored.summary).toMatchObject({ stats: { created: 0 }, changes: { added: 1 } });
      expect(restored.identities).toEqual(firstRound.identities);
      const identities = new Map([['job-1', 'another-id']]);
      expect(() => inspectRound(ctx, target, next, { ...empty, identities })).toThrow(/身份丢失/);
    } finally {
      discover.mockRestore();
    }
  });

  it('拒绝错误身份、空正文、凭据链接和缺失的本轮观察', () => {
    const db = ctx.database.client;
    db.exec("UPDATE jobs SET recruitment_category='campus'");
    expect(() => inspectRound(ctx, target, taskId)).toThrow(/渠道/);
    db.exec("UPDATE jobs SET recruitment_category='internship',description='  '");
    expect(() => inspectRound(ctx, target, taskId)).toThrow(/正文/);
    db.exec("UPDATE jobs SET description='正文',detail_url='https://user:private@example.org/'");
    expect(() => inspectRound(ctx, target, taskId)).toThrow('职位标题、正文或详情地址无效。');
    db.exec("UPDATE jobs SET detail_url='http://example.org/jobs'; DELETE FROM job_observations");
    expect(() => inspectRound(ctx, target, taskId)).toThrow(/观察/);
  });

  it('拒绝统计不守恒、部分覆盖和缺失扫描，即便同步任务本身成功', () => {
    const update = ctx.database.client.prepare(
      'UPDATE tasks SET public_state=json_set(public_state,?,?) WHERE id=?',
    );
    const path = '$.scans.' + sourceId;
    update.run(path + '.stats.discovered', 5, taskId);
    expect(() => inspectRound(ctx, target, taskId)).toThrow(/统计/);
    update.run(path + '.coverage', 'partial', taskId);
    expect(() => inspectRound(ctx, target, taskId)).toThrow(/覆盖/);
    update.run(path, null, taskId);
    expect(() => inspectRound(ctx, target, taskId)).toThrow(/缺失/);
  });

  it('详情成功还需核对完成位置、失败记录与列表身份', () => {
    const id = ctx.ids.generate();
    const db = ctx.database.client;
    const raw = { title: '工程实习生' };
    const hash = contentHash(raw);
    const version = composition.registry.resolve(target.source.adapterKey, {}).metadata.version;
    const inspect = (): ReturnType<typeof inspectRound> =>
      inspectRound(ctx, target, taskId, undefined, version);
    expect(inspect).toThrow(/缺少详情任务/);
    db.prepare(
      `INSERT INTO tasks(id,task_type,private_state,public_state,status,idempotency_key,available_at,created_at)
       VALUES(?,'source.job-detail',?,?,'succeeded','evidence-detail',0,0)`,
    ).run(
      id,
      JSON.stringify({
        runId: taskId,
        sourceId,
        items: [
          {
            listContentHash: hash,
            adapterVersion: version,
            discovered: {
              externalJobId: 'job-1',
              sourceUrl: 'https://careers.example.com/jobs/job-1',
              raw,
            },
          },
        ],
      }),
      JSON.stringify({ completed: [0], failures: [] }),
    );
    expect(inspect).toThrow(/缺少本次输入/);
    db.prepare(
      `INSERT INTO source_job_details
       (source_id,external_job_id,list_content_hash,adapter_version,status,detail_json,fetched_at,updated_at)
       VALUES(?,'job-1',?,?,'succeeded','{}',0,0)`,
    ).run(sourceId, hash, version);
    expect(inspect().summary.details).toMatchObject([{ taskId: id, completed: 1 }]);
    db.prepare('UPDATE source_job_details SET list_content_hash=?').run(contentHash({}));
    expect(inspect).toThrow(/缺少本次输入/);
    db.prepare('UPDATE source_job_details SET list_content_hash=?,adapter_version=?').run(
      hash,
      'other',
    );
    expect(inspect).toThrow(/缺少本次输入/);
    const skip = db.prepare(
      "UPDATE tasks SET public_state=json_set(public_state,'$.skipped',json(?)) WHERE id=?",
    );
    skip.run(JSON.stringify([{ index: 0, reason: 'superseded' }]), id);
    expect(inspect).toThrow(/不能按过期/);
    db.prepare('UPDATE jobs SET source_payload_hash=?').run(contentHash({}));
    expect(inspect().summary.details).toMatchObject([{ completed: 0, superseded: 1 }]);
    skip.run('[]', id);
    const changeId = db.prepare(
      "UPDATE tasks SET private_state=json_set(private_state,'$.items[0].discovered.externalJobId',?) WHERE id=?",
    );
    changeId.run('other', id);
    expect(inspect).toThrow(/职位观察/);
    changeId.run('job-1', id);
    db.prepare(
      "UPDATE tasks SET public_state=json_set(public_state,'$.completed[0]',1) WHERE id=?",
    ).run(id);
    expect(inspect).toThrow(/位置/);
    db.prepare(
      "UPDATE tasks SET public_state=json_set(public_state,'$.failures[0]',0) WHERE id=?",
    ).run(id);
    expect(inspect).toThrow(/详情任务失败/);
  });
});
