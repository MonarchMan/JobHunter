import { readFile } from 'node:fs/promises';
import { SeededRandom } from '@jobhunter/common/testing';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import {
  HandlerRegistry,
  RetryPolicy,
  ScheduleService,
  TaskService,
  WorkerEngine,
} from '@jobhunter/common/tasks';
import { createSourceSyncTaskHandler } from '@jobhunter/recruitment/sync/job-sync-handler';
import { createSourceJobDetailTaskHandler } from '@jobhunter/recruitment/sync/job-detail-handler';
import { createBilibiliCampusAdapter } from '@jobhunter/recruitment';
import { scanTaskProjection } from '@jobhunter/recruitment/persistence/scan-task-sql';
import {
  JobDetailService,
  type JobDetailCommand,
} from '@jobhunter/recruitment/sync/job-detail-service';
import { JobSyncService, type JobSyncResult } from '@jobhunter/recruitment/sync/job-sync-service';
import { sourceJobDetailTaskPayloadSchema } from '@jobhunter/recruitment/sync/job-detail-handler';
import type { SyncTrigger } from '@jobhunter/recruitment/sync-model';
import {
  contentHash,
  parseContentHash,
  parseId,
  utcInstant,
  type UtcInstant,
} from '@jobhunter/common/domain';
import { parseNormalizedJob } from '@jobhunter/recruitment/domain';
import {
  AdapterRegistry,
  SourceError,
  type DiscoveryEvent,
  type JobSourceAdapter,
  type SourceHttpClient,
  type SourceHttpResponse,
} from '@jobhunter/recruitment/source-contracts';
import { createBeisenManufacturingAdapter } from '../src/sources/shared/beisen/adapter.js';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { z } from 'zod';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  openSqliteDatabase,
  type SqliteDatabaseHandle,
} from '@jobhunter/common/persistence/connection';
import { SqliteUnitOfWork } from '@jobhunter/recruitment/persistence/unit-of-work';
import { SqliteWebDiagnosticsRepository } from '@jobhunter/recruitment/persistence/web-diagnostics-repository';

const companyId = parseId('018f0000-0000-7000-8000-000000000001', 'Company');
const sourceId = parseId('018f0000-0000-7000-8000-000000000002', 'JobSource');

/** 独立验证冻结列表能还原逐职位服务输入。 */
function detailCommands(row: string): JobDetailCommand[] {
  const batch = sourceJobDetailTaskPayloadSchema.parse(JSON.parse(row));
  return batch.items.map((item) => ({
    ...item,
    sourceId: parseId(batch.sourceId, 'JobSource'),
    runId: parseId(batch.runId, 'SyncRun'),
    listContentHash: parseContentHash(item.listContentHash),
  }));
}

/** 构造测试输入或执行断言的辅助逻辑。 */
class TestClock {
  #now = utcInstant(1_000);

  public now(): UtcInstant {
    return this.#now;
  }

  /** 执行测试替身或时钟的操作。 */
  public advance(milliseconds = 1_000): void {
    this.#now = utcInstant(this.#now + milliseconds);
  }
}

/** 构造测试输入或执行断言的辅助逻辑。 */
class SequentialIds {
  #counter = 0x1000;

  public generate(): string {
    const suffix = this.#counter.toString(16).padStart(12, '0');
    this.#counter += 1;
    return `018f0000-0000-7000-8000-${suffix}`;
  }
}

/** 构造测试输入或执行断言的辅助逻辑。 */
interface FixtureJob {
  readonly direction?: string;
  readonly family?: '产品' | '研发';
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly token?: string;
  readonly failNormalize?: boolean;
  readonly missingOfficialBody?: boolean;
  readonly publishedAt?: UtcInstant;
  readonly locations?: string[];
}

/** 构造测试输入或执行断言的辅助逻辑。 */
interface AdapterScenario {
  useListEvidence?: boolean;
  readonly filters?: string[][];
  readonly singleCategoryOnly?: true;
  reportedCount?: number;
  absenceReliable?: boolean;
  jobs: FixtureJob[];
  coverage: 'complete' | 'partial';
  cursor: string;
  throwAfter: number | null;
  detailFailure: boolean;
  detailError?: (id: string) => SourceError | undefined;
  detailFetches: number;
}

/** 构造测试输入或执行断言的辅助逻辑。 */
function fixtureAdapter(
  scenario: AdapterScenario,
  deferredDetails = false,
  requiredDetails = false,
): JobSourceAdapter<Record<string, never>, { readonly description: string }> {
  return {
    metadata: {
      key: 'fixture.sync',
      version: '1.0.0',
      company: { slug: 'fixture', name: 'Fixture' },
      recruitmentType: 'social',
      canonicalEntryUrl: 'https://careers.example.com/jobs',
      officialHosts: ['careers.example.com'],
      capabilities: {
        detail: requiredDetails ? 'required' : deferredDetails ? 'deferred' : 'inline',
        pagination: 'page',
        transport: 'json',
      },
      defaultRateLimit: { requestsPerMinute: 60, burst: 2 },
      externalIdFingerprintVersion: null,
    },
    configSchema: z.object({}).strict(),
    detailEvidence(raw) {
      const job = raw as FixtureJob;
      return {
        locations: scenario.useListEvidence ? (job.locations ?? []) : [],
        hasUpdateTime: Boolean(scenario.useListEvidence && job.token),
      };
    },
    ...(scenario.filters
      ? {
          ...(scenario.singleCategoryOnly ? { singleCategoryOnly: true as const } : {}),
          categories: [
            ['1', '技术产品', ['研发', '产品']],
            ['4', '软件开发', '研发'],
            ['3', '产品线', '产品'],
            ['2', '营销', '市场'],
          ] as const,
          categoryId: (raw: unknown) => {
            const value = (raw as FixtureJob).direction;
            return value?.includes(',') ? value.split(',') : (value ?? null);
          },
          listFamily: (raw: unknown) => (raw as FixtureJob).family ?? null,
        }
      : {}),
    async *discover(context): AsyncIterable<DiscoveryEvent> {
      scenario.filters?.push([...(context.categoryIds ?? [])]);
      await Promise.resolve();
      let count = 0;
      for (const raw of scenario.jobs) {
        const selected = context.categoryIds;
        if (selected && !raw.direction?.split(',').some((id) => selected.includes(id))) continue;
        yield {
          type: 'job',
          job: {
            externalJobId: raw.id,
            sourceUrl: `https://careers.example.com/jobs/${raw.id}?utm_source=fixture`,
            raw,
            ...(raw.missingOfficialBody
              ? { skip: { reason: 'missing_official_body', recruitmentCategory: 'social' } }
              : {}),
          },
        };
        count += 1;
        if (scenario.throwAfter === count) {
          throw new SourceError('temporary', 'Fixture page failed.');
        }
      }
      yield { type: 'page', page: 1, discoveredCount: count };
      yield {
        type: 'complete',
        coverage: scenario.coverage,
        cursor: scenario.filters ? null : scenario.cursor,
        pages: 1,
        discoveredCount: scenario.reportedCount ?? count,
        ...(scenario.absenceReliable === undefined
          ? {}
          : {
              diagnostics: {
                reason: null,
                retryable: false,
                absenceReliable: scenario.absenceReliable,
              },
            }),
      };
    },
    ...(deferredDetails || requiredDetails
      ? {
          fetchDetail(job) {
            scenario.detailFetches += 1;
            const error = scenario.detailError?.(job.externalJobId);
            if (error) return Promise.reject(error);
            if (scenario.detailFailure) {
              return Promise.reject(new SourceError('temporary', 'Fixture detail failed.'));
            }
            const { description } = job.raw as FixtureJob;
            return Promise.resolve({
              description:
                description === '暂无' || description === ''
                  ? description
                  : `Detailed ${job.externalJobId}.`,
            });
          },
          hasMissingOfficialBody(detail) {
            return detail.description === '';
          },
        }
      : {}),
    normalize(input, context) {
      const raw = input.discovered.raw as FixtureJob;
      if (raw.failNormalize) {
        return Promise.reject(new SourceError('parse_changed', 'Fixture normalization failed.'));
      }
      return Promise.resolve({
        ...(input.detail?.description === '暂无' ? { missingOfficialBody: true as const } : {}),
        job: parseNormalizedJob({
          companyId: context.companyId,
          sourceId: context.sourceId,
          externalJobId: raw.id,
          title: raw.title,
          department: null,
          jobFamily: raw.family ?? '研发',
          locations: raw.locations ?? ['北京'],
          employmentType: '全职',
          experienceText: null,
          educationText: null,
          description: input.detail?.description ?? raw.description,
          detailUrl: `https://careers.example.com/jobs/${raw.id}`,
          applyUrl: `https://careers.example.com/jobs/${raw.id}/apply`,
          publishedAt: raw.publishedAt ?? null,
        }),
        provenance: { title: '$.title', description: '$.description' },
        sourcePrivateJson: {},
      });
    },
    healthCheck: () =>
      Promise.resolve({
        status: 'healthy',
        checkedAt: 1,
        latencyMs: 1,
        signals: [{ key: 'fixture_shape', ok: true, diagnostic: null }],
        errorCategory: null,
      }),
  };
}

const unusedHttp: SourceHttpClient = {
  request: () => Promise.reject(new Error('Fixture adapter does not use HTTP.')),
};

const resources: {
  readonly root: Awaited<ReturnType<typeof createTemporaryDataRoot>>;
  readonly handle: SqliteDatabaseHandle;
}[] = [];

afterEach(async () => {
  for (const resource of resources.splice(0)) {
    resource.handle.close();
    await resource.root.cleanup();
  }
});

/** 构造测试输入或执行断言的辅助逻辑。 */
interface SyncFixture {
  readonly root: Awaited<ReturnType<typeof createTemporaryDataRoot>>;
  readonly handle: SqliteDatabaseHandle;
  readonly clock: TestClock;
  readonly ids: SequentialIds;
  readonly scenario: AdapterScenario;
  readonly service: JobSyncService;
  readonly uow: SqliteUnitOfWork;
  readonly details: JobDetailService;
  readonly row: (sql: string, ...params: unknown[]) => unknown;
  readonly value: (sql: string, ...params: unknown[]) => unknown;
  readonly commands: () => JobDetailCommand[];
}

/** 构造测试输入或执行断言的辅助逻辑。 */
async function setup(
  options: {
    readonly rejectAllJobs?: boolean;
    readonly target?: { family: '研发' | '产品' };
    readonly categoryFilterEnabled?: () => boolean;
    readonly singleCategoryOnly?: true;
    readonly deferredDetails?: boolean;
    readonly requiredDetails?: boolean;
    readonly unseenBatchSize?: number;
    readonly blockedSources?: () => ReadonlySet<string>;
  } = {},
): Promise<SyncFixture> {
  const root = await createTemporaryDataRoot('jobhunter-sync-');
  const handle = openSqliteDatabase({ dataRoot: root.path });
  resources.push({ root, handle });
  const policy = {
    staleAfterMisses: 1,
    closeAfterMisses: 2,
    degradedAfterFailures: 2,
    unhealthyAfterFailures: 3,
    enrichNewRevisions: true,
    requestTimeoutMs: 1_000,
  };
  handle.client
    .prepare(
      `INSERT INTO companies
       (id, slug, name, aliases_json, industry, size_tag, enabled, created_at, updated_at)
       VALUES (?, 'fixture', 'Fixture', '[]', NULL, 'large', 1, 1, 1)`,
    )
    .run(companyId);
  const channelId = '018f0000-0000-7000-8200-000000000103';
  handle.client
    .prepare(
      `INSERT INTO source_channels
       (id, company_id, channel, slug, enabled, created_at, updated_at)
       VALUES (?, ?, 'social', 'fixture-social', 1, 1, 1)`,
    )
    .run(channelId, companyId);
  handle.client
    .prepare(
      `INSERT INTO job_sources
       (id, company_id, channel_id, slug, adapter_key, base_url, config_json,
        sync_policy_version, sync_policy_json, enabled, support_status, support_note,
        health_status, consecutive_failures, last_success_at, last_failure_at, created_at, updated_at)
       VALUES (?, ?, ?, 'fixture-social', 'fixture.sync', 'https://careers.example.com/jobs',
               '{}', 'v1', ?, 1, 'supported', NULL, 'unknown', 0, NULL, NULL, 1, 1)`,
    )
    .run(sourceId, companyId, channelId, JSON.stringify(policy));

  const clock = new TestClock();
  const ids = new SequentialIds();
  const scenario: AdapterScenario = {
    ...(options.target ? { filters: [] } : {}),
    ...(options.singleCategoryOnly ? { singleCategoryOnly: true } : {}),
    absenceReliable: true,
    jobs: [
      { id: 'job-1', title: 'Agent Engineer', description: 'Build agents.' },
      { id: 'job-2', title: 'LLM Engineer', description: 'Build LLM applications.' },
      { id: 'job-3', title: 'RAG Engineer', description: 'Build retrieval systems.' },
    ],
    coverage: 'complete',
    cursor: 'cursor-1',
    throwAfter: null,
    detailFailure: false,
    detailFetches: 0,
  };
  const registry = new AdapterRegistry();
  registry.register(fixtureAdapter(scenario, options.deferredDetails, options.requiredDetails));
  const uow = new SqliteUnitOfWork(handle.client, options.blockedSources);
  const service = new JobSyncService({
    uow,
    registry,
    http: unusedHttp,
    clock,
    ids,
    ...(options.target
      ? {
          ...(options.categoryFilterEnabled
            ? { categoryFilterEnabled: options.categoryFilterEnabled }
            : {}),
          jobIntakePolicy: {
            allowedJobFamilies: () => (options.target ? [options.target.family] : []),
            isReady: () => true,
            accepts: (job: { jobFamily: string | null }) =>
              job.jobFamily === options.target?.family,
          },
        }
      : options.rejectAllJobs !== undefined
        ? {
            jobIntakePolicy: {
              allowedJobFamilies: () => [],
              isReady: () => true,
              accepts: () => !options.rejectAllJobs,
            },
          }
        : {}),
    options: {
      normalizerVersion: 'normalize-v1',
      unseenBatchSize: options.unseenBatchSize ?? 100,
    },
  });

  const { client } = handle;
  const details = new JobDetailService({
    registry,
    http: unusedHttp,
    uow,
    clock,
    ids,
    normalizerVersion: 'normalize-v1',
  });
  return {
    root,
    handle,
    clock,
    ids,
    scenario,
    service,
    uow,
    details,
    row: (sql, ...params) => client.prepare(sql).get(...params),
    value: (sql, ...params) =>
      client
        .prepare(sql)
        .pluck()
        .get(...params),
    commands: () =>
      (
        client
          .prepare(
            "SELECT private_state FROM tasks WHERE task_type='source.job-detail' ORDER BY created_at,id",
          )
          .pluck()
          .all() as string[]
      ).flatMap(detailCommands),
  };
}

/** 构造测试输入或执行断言的辅助逻辑。 */
async function run(
  fixture: SyncFixture,
  trigger: SyncTrigger = 'manual',
  signal = new AbortController().signal,
): Promise<JobSyncResult> {
  const result = await fixture.service.run({ sourceId, trigger }, signal);
  fixture.clock.advance();
  return result;
}

/** 单独统计同步生成的后续任务，排除本次扫描本身。 */
function count(
  handle: SqliteDatabaseHandle,
  table: 'jobs' | 'job_observations' | 'tasks' | 'entities' | 'source_job_details' | 'events',
): number {
  const filter = table === 'tasks' ? " WHERE task_type!='source.sync'" : '';
  return handle.client.prepare(`SELECT count(*) FROM ${table}${filter}`).pluck().get() as number;
}

/** 按实际调度规则入队一次，通过相同队列检查失败位置及重试。 */
function enqueueSync(
  f: SyncFixture,
  registry: HandlerRegistry,
): { worker: WorkerEngine; tasks: TaskService; task: ReturnType<TaskService['enqueue']>['task'] } {
  const queue = new SqliteTaskRepository(f.handle.client);
  const deps = { queue, clock: f.clock, ids: f.ids };
  const tasks = new TaskService(deps, registry);
  const worker = new WorkerEngine({
    ...deps,
    registry,
    isQueueBusy: () => false,
    retryPolicy: new RetryPolicy(new SeededRandom(42), { baseDelayMs: 100, jitterRatio: 0 }),
    scheduleService: new ScheduleService(deps, registry),
    options: { workerId: 'batch-test', heartbeatIntervalMs: 100, shutdownGraceMs: 100 },
  });
  const { task } = tasks.enqueue({
    taskType: 'source.sync',
    payload: { sourceId, trigger: 'manual' },
    idempotencyKey: 'sync-one',
  });
  return { worker, tasks, task };
}
describe('JobSyncService', () => {
  it('真实调度只创建同步与详情各一条，评分恢复不重扫，详情只重试失败位置', async () => {
    const f = await setup({ deferredDetails: true });
    const registry = new HandlerRegistry();
    const discover = vi.spyOn(f.service, 'run');
    let fail = true;
    registry.register(
      createSourceSyncTaskHandler(f.service, {
        scoringStage: {
          run: ({ jobIds }) =>
            Promise.resolve({
              kind: 'completed',
              progress: {
                degraded: 0,
                items: jobIds.map((jobId) => ({
                  jobId,
                  status: fail ? 'failed' : 'succeeded',
                  result: null,
                  error: fail ? '评分失败' : null,
                })),
              },
            }),
        },
      }),
    );
    const calls: string[] = [];
    registry.register(
      createSourceJobDetailTaskHandler({
        run: ({ discovered }) => {
          calls.push(discovered.externalJobId);
          return fail && discovered.externalJobId === 'job-2'
            ? Promise.reject(new SourceError('not_found', '详情未找到'))
            : Promise.resolve('enriched' as const);
        },
      }),
    );
    const { worker, tasks, task } = enqueueSync(f, registry);
    await worker.runOnce('source.sync');
    const db = f.handle.client;
    expect(tasks.get(task.id)).toMatchObject({
      status: 'failed',
      result: { scans: { [sourceId]: { status: 'succeeded', stats: { created: 3 } } } },
    });
    expect(db.prepare('SELECT count(*) FROM tasks').pluck().get()).toBe(2);
    expect(db.prepare('SELECT DISTINCT task_id FROM job_observations').pluck().all()).toEqual([
      task.id,
    ]);
    expect(db.prepare('SELECT count(*) FROM sync_seen_jobs').pluck().get()).toBe(0);
    await worker.runOnce('source.job-detail');
    expect(calls).toEqual(['job-1', 'job-2', 'job-3']);
    const detail = tasks.list().find((record) => record.taskType === 'source.job-detail');
    if (!detail) throw new Error('No batch');
    expect(detail.result).toEqual({
      completed: [0, 2],
      failures: [{ index: 1, message: '详情未找到' }],
    });
    fail = false;
    tasks.retryFailed(task.id, 'retry-sync');
    tasks.retryFailed(detail.id, 'retry-detail');
    expect(tasks.get(task.id)).toMatchObject({
      status: 'pending',
      result: null,
      errorSummary: null,
    });
    await worker.runOnce('source.sync');
    await worker.runOnce('source.job-detail');
    expect(discover).toHaveBeenCalledTimes(1);
    expect(tasks.get(task.id)).toMatchObject({
      status: 'succeeded',
      attemptCount: 2,
      result: { scans: { [sourceId]: { stats: { created: 3 } } } },
    });
    expect(calls).toEqual(['job-1', 'job-2', 'job-3', 'job-2']);
    expect(tasks.get(detail.id)?.status).toBe('succeeded');
  });
  it('列表重扫复用原任务，覆盖同一职位观察并清空未完成的统计', async () => {
    const f = await setup();
    const db = f.handle.client;
    const registry = new HandlerRegistry();
    registry.register(createSourceSyncTaskHandler(f.service));
    const { worker, tasks, task } = enqueueSync(f, registry);
    f.scenario.throwAfter = 1;
    await worker.runOnce();
    expect(tasks.get(task.id)).toMatchObject({
      status: 'pending',
      result: null,
      errorSummary: null,
    });
    expect(
      db.prepare('SELECT active_sync_task_id FROM job_sources WHERE id=?').pluck().get(sourceId),
    ).toBeNull();
    f.clock.advance(1000);
    f.scenario.throwAfter = null;
    await worker.runOnce();
    expect(tasks.get(task.id)).toMatchObject({
      status: 'succeeded',
      attemptCount: 2,
      result: { scans: { [sourceId]: { stats: { created: 2, unchanged: 1, discovered: 3 } } } },
    });
    expect(db.prepare('SELECT count(*) FROM tasks').pluck().get()).toBe(1);
    expect(
      db.prepare('SELECT count(*),min(observed_at) FROM job_observations').raw().get(),
    ).toEqual([3, f.clock.now()]);
  });
  it('北森同页坏条目只隔离自身，身份缺失或业务失败均不得下架旧职位', async () => {
    const f = await setup();
    const registry = new AdapterRegistry();
    const host = 'careers.example.com';
    registry.register(
      createBeisenManufacturingAdapter({ slug: 'fixture', name: 'Fixture' }, host, 'social', {
        sourceKey: 'fixture.sync',
      }),
    );
    const row = {
      Id: '00000000-0000-4000-8000-000000000001',
      CategoryId: '1',
      LocNames: ['北京市'],
      Duty: '研发',
      JobAdName: '合成工程师',
    };
    const peer = { ...row, Id: '00000000-0000-4000-8000-000000000002' };
    let rows = [row];
    let code = 200;
    const service = new JobSyncService({
      uow: f.uow,
      registry,
      clock: f.clock,
      ids: f.ids,
      http: {
        request: <T>(): Promise<SourceHttpResponse<T>> =>
          Promise.resolve({
            body: { Code: code, Data: rows, Count: rows.length } as T,
            status: 200,
            headers: new Headers(),
            url: `https://${host}`,
          }),
      },
      options: { normalizerVersion: 'normalize-v1' },
    });
    const fixture = { ...f, service };
    expect(await run(fixture)).toMatchObject({ stats: { created: 1 } });
    rows = [{ ...row, JobAdName: '', Duty: '坏数据' }, peer];
    expect(await run(fixture)).toMatchObject({
      status: 'succeeded',
      stats: { created: 1, isolated: 1, revised: 0, staled: 0 },
    });
    rows = [{ ...row, Id: '' }, peer];
    expect(await run(fixture)).toMatchObject({
      status: 'partial',
      stats: { unchanged: 1, staled: 0 },
    });
    rows = [];
    code = 500;
    expect(await run(fixture)).toMatchObject({ status: 'failed', errorCategory: 'parse_changed' });
    expect(
      f.row(
        'SELECT title, description, last_seen_at, missing_count FROM jobs WHERE external_job_id = ?',
        row.Id,
      ),
    ).toEqual({
      title: row.JobAdName,
      description: '岗位职责\n研发',
      last_seen_at: 2000,
      missing_count: 0,
    });
  });

  it('地点变为未知或境外、意向改变时只登记观察，恢复旧职位并保留原正文', async () => {
    const policy = { rejectAllJobs: false };
    const fixture = await setup(policy);
    await run(fixture);
    const original = fixture.scenario.jobs;
    fixture.scenario.jobs = [];
    await run(fixture);
    await run(fixture);
    policy.rejectAllJobs = true;
    fixture.scenario.jobs = original.map((job, index) => ({
      ...job,
      title: '不应覆盖原职位',
      locations: [['未知市'], ['东京'], ['北京']][index] ?? [],
    }));
    for (const restored of [3, 0]) {
      expect(await run(fixture)).toMatchObject({
        status: 'succeeded',
        stats: {
          skippedNonDomestic: 1,
          skippedUnknownRegion: 1,
          skippedOutOfScope: 1,
          restored,
          revised: 0,
          staled: 0,
          closed: 0,
        },
        scorableJobIds: [],
      });
    }
    const rows = fixture.handle.client
      .prepare(
        'SELECT status, missing_count, last_seen_at, title FROM jobs ORDER BY external_job_id',
      )
      .all();
    expect(rows).toEqual(
      original.map(({ title }) => ({
        title,
        status: 'active',
        missing_count: 0,
        last_seen_at: 5_000,
      })),
    );
    expect(count(fixture.handle, 'job_observations')).toBe(9);
  });

  it('缺少可靠性证据或全部行隔离均不触发未见处理', async () => {
    const fixture = await setup();
    await run(fixture);
    fixture.scenario.jobs = [];
    delete fixture.scenario.absenceReliable;
    expect(await run(fixture)).toMatchObject({ stats: { staled: 0 } });
    fixture.scenario.absenceReliable = false;
    fixture.handle.client.exec(
      "UPDATE job_sources SET health_status='degraded', consecutive_failures=2",
    );
    expect(await run(fixture)).toMatchObject({
      status: 'succeeded',
      coverage: 'complete',
      stats: { staled: 0, closed: 0 },
    });
    expect(
      fixture.row('SELECT health_status, consecutive_failures FROM job_sources'),
    ).toMatchObject({ health_status: 'healthy', consecutive_failures: 0 });
    fixture.scenario.absenceReliable = true;
    for (const size of [1, 6]) {
      fixture.scenario.jobs = Array.from({ length: size }, (_, i) => ({
        id: `malformed-${String(i)}`,
        title: '异常',
        description: '',
        failNormalize: true,
      }));
      expect(await run(fixture)).toMatchObject({
        status: 'partial',
        stats: { isolated: size, staled: 0, closed: 0 },
      });
    }
    expect(fixture.value('SELECT sum(missing_count) FROM jobs')).toBe(0);
  });

  it('未见处理的第二批出错时回滚第一批及其计数，下一轮从零开始', async () => {
    const fixture = await setup({ unseenBatchSize: 1 });
    await run(fixture);
    fixture.scenario.jobs = [];
    const db = fixture.handle.client;
    db.exec(`CREATE TEMP TRIGGER fail_second BEFORE UPDATE OF missing_count ON jobs
      WHEN OLD.external_job_id = 'job-2' BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`);
    expect(await run(fixture)).toMatchObject({
      status: 'partial',
      coverage: 'partial',
      stats: { staled: 0, closed: 0 },
    });
    expect(db.prepare('SELECT sum(missing_count) FROM jobs').pluck().get()).toBe(0);
    db.exec('DROP TRIGGER fail_second');
    expect(await run(fixture)).toMatchObject({ stats: { staled: 3, closed: 0 } });
  });

  it('浏览器后页失败时首页已经提交，未见职位不下架，重试不重复入库', async ({ signal }) => {
    const fixture = await setup();
    await run(fixture);
    const registry = new AdapterRegistry();
    const adapter = createBilibiliCampusAdapter();
    registry.register({ ...adapter, metadata: { ...adapter.metadata, key: 'fixture.sync' } });
    const row = z
      .record(z.string(), z.unknown())
      .parse(
        JSON.parse(
          await readFile(
            new URL('./sources/fixtures/bilibili/campus/job.json', import.meta.url),
            'utf8',
          ),
        ),
      );
    const db = fixture.handle.client;
    const countJob = db
      .prepare("SELECT count(*) FROM jobs WHERE external_job_id='900000010'")
      .pluck();
    let committedBeforeFailure: unknown;
    const service = new JobSyncService({
      uow: fixture.uow,
      registry,
      http: unusedHttp,
      clock: fixture.clock,
      ids: fixture.ids,
      options: { normalizerVersion: 'normalize-v1' },
      page: {
        snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
        collect: async (request) => {
          if (!request.onPage) throw new Error('Streaming consumer missing.');
          await request.onPage({
            page: 1,
            total: 2,
            url: request.url,
            records: [row],
            capturedAt: fixture.clock.now(),
          });
          committedBeforeFailure = countJob.get();
          throw new SourceError('temporary', 'Next page failed.');
        },
      },
    });
    const sync = (): Promise<JobSyncResult> => service.run({ sourceId, trigger: 'manual' }, signal);
    expect(await sync()).toMatchObject({
      status: 'partial',
      coverage: 'partial',
      errorCategory: 'temporary',
      stats: { created: 1 },
    });
    expect(committedBeforeFailure).toBe(1);
    expect(await sync()).toMatchObject({ status: 'partial', stats: { created: 0, unchanged: 1 } });
    expect(countJob.get()).toBe(1);
    expect(db.prepare('SELECT sum(missing_count) FROM jobs').pluck().get()).toBe(0);
  });

  it('完成事件和实际产出不一致，或提交终态失败时，旧职位缺失次数不变', async () => {
    const fixture = await setup();
    await run(fixture);
    fixture.scenario.jobs = [];
    fixture.scenario.reportedCount = 1;
    expect(await run(fixture)).toMatchObject({
      status: 'failed',
      errorCategory: 'parse_changed',
      stats: { staled: 0 },
    });
    delete fixture.scenario.reportedCount;
    const db = fixture.handle.client;
    db.exec(`CREATE TEMP TRIGGER fail_finish BEFORE UPDATE OF public_state ON tasks
      WHEN OLD.task_type='source.sync' AND NEW.status='succeeded' AND EXISTS(SELECT 1 FROM json_each(NEW.public_state,'$.scans') WHERE value->>'$.status'='succeeded')
      BEGIN SELECT RAISE(ABORT, 'fixture finalization failure'); END`);
    expect(await run(fixture)).toMatchObject({
      status: 'partial',
      stats: { staled: 0, closed: 0 },
    });
    expect(db.prepare('SELECT sum(missing_count) FROM jobs').pluck().get()).toBe(0);
  });

  it('官网列表原文变化只刷新来源哈希，过滤后清空，重新观察时恢复', async () => {
    for (const options of [{}, { requiredDetails: true }, { deferredDetails: true }]) {
      const f = await setup(options);
      const raw = f.scenario.jobs[0];
      if (!raw) throw new Error('Missing fixture job.');
      f.scenario.jobs = [raw];
      await run(f);
      const db = f.handle.client;
      const read = db.prepare(
        'SELECT source_payload_hash, content_id, content_hash, updated_at FROM jobs WHERE external_job_id = ?',
      );
      const initial = read.get(raw.id) as { source_payload_hash: string };
      expect(initial.source_payload_hash).toBe(contentHash(raw));

      // 1、旧组合哈希在下一次观察时被替换，即使列表和标准化内容都没变。
      db.prepare('UPDATE jobs SET source_payload_hash = ? WHERE external_job_id = ?').run(
        contentHash({ discovered: raw, detail: null }),
        raw.id,
      );
      expect(await run(f)).toMatchObject({ stats: { unchanged: 1 }, scorableJobIds: [] });
      expect(read.get(raw.id)).toEqual(initial);

      // 2、只改变原始字段，不应修订正文、改变更新时间或重新评分。
      const next = { ...raw, token: 'changed' };
      f.scenario.jobs = [next];
      expect(await run(f)).toMatchObject({ stats: { unchanged: 1 }, scorableJobIds: [] });
      const refreshed = { ...initial, source_payload_hash: contentHash(next) };
      expect(read.get(raw.id)).toEqual(refreshed);

      // 3、只登记观察时撤销补全资格，重新通过过滤后恢复同一输入。
      f.scenario.jobs = [{ ...next, locations: ['东京'] }];
      expect(await run(f)).toMatchObject({ stats: { skippedNonDomestic: 1 } });
      expect(read.get(raw.id)).toEqual({ ...initial, source_payload_hash: null });
      f.scenario.jobs = [next];
      expect(await run(f)).toMatchObject({ stats: { unchanged: 1 } });
      expect(read.get(raw.id)).toEqual(refreshed);
    }
  });

  it('已过滤、已隔离和本轮已缺失的职位不再接受旧详情', async ({ signal }) => {
    const f = await setup({ deferredDetails: true });
    await run(f);
    const commands = f.commands();
    expect(commands).toHaveLength(3);
    f.scenario.jobs = f.scenario.jobs
      .slice(0, 2)
      .map((job, index) =>
        index === 0 ? { ...job, locations: ['东京'] } : { ...job, failNormalize: true },
      );
    expect(await run(f)).toMatchObject({
      stats: { skippedNonDomestic: 1, isolated: 1, staled: 1 },
    });
    expect(
      f.handle.client
        .prepare('SELECT source_payload_hash FROM jobs WHERE missing_count = 0')
        .pluck()
        .all(),
    ).toEqual([null, null]);
    for (const command of commands) await f.details.run(command, signal);
    expect(f.scenario.detailFetches).toBe(0);
    expect(count(f.handle, 'source_job_details')).toBe(0);
  });

  it('新列表可独立补全，迟到的成功、失败和排队旧输入均不能改写新内容', async ({ signal }) => {
    const f = await setup({ deferredDetails: true });
    const db = f.handle.client;
    const adapter = fixtureAdapter(f.scenario, true);
    const registry = new AdapterRegistry();
    registry.register(adapter);
    const service = new JobDetailService({
      uow: f.uow,
      registry,
      http: unusedHttp,
      clock: f.clock,
      ids: f.ids,
      normalizerVersion: 'normalize-v1',
    });
    const commands = f.commands;
    await run(f);
    expect(await run(f)).toMatchObject({ stats: { followupEnqueued: 0 } });
    const [old, failing, queued] = commands();
    if (!old || !failing || !queued || !adapter.fetchDetail) throw new Error('Missing old inputs.');
    const pending = Promise.withResolvers<{ description: string }>();
    const failure = Promise.withResolvers<{ description: string }>();
    const fetch = vi
      .spyOn(adapter, 'fetchDetail')
      .mockReturnValueOnce(pending.promise)
      .mockReturnValueOnce(failure.promise);
    const first = service.run(old, signal);
    const second = service.run(failing, signal);
    // 包含一条仅列表原文变化、标准化内容不变的记录。
    f.scenario.jobs = f.scenario.jobs.map((job, index) =>
      index === 2 ? { ...job, token: 'changed' } : { ...job, title: '新职位' },
    );
    expect(await run(f)).toMatchObject({ stats: { revised: 2, followupEnqueued: 1 } });
    const latest = commands()[3];
    if (!latest) throw new Error('Missing new input.');
    await service.run(latest, signal);
    pending.resolve({ description: '过期详情' });
    failure.reject(new SourceError('temporary', '迟到的错误'));
    expect(await Promise.all([first, second, service.run(queued, signal)])).toEqual([
      'superseded',
      'superseded',
      'superseded',
    ]);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(
      db
        .prepare(
          "SELECT title,description,source_payload_hash FROM jobs WHERE external_job_id='job-1'",
        )
        .get(),
    ).toEqual({
      title: '新职位',
      description: 'Detailed job-1.',
      source_payload_hash: contentHash(latest.discovered.raw),
    });
    expect(db.prepare('SELECT list_content_hash, status FROM source_job_details').all()).toEqual([
      { list_content_hash: latest.listContentHash, status: 'succeeded' },
    ]);
    f.scenario.jobs = f.scenario.jobs.map((job) => ({ ...job, title: '再次变更' }));
    await run(f);
    expect(
      db.prepare("SELECT description FROM jobs WHERE external_job_id='job-1'").pluck().get(),
    ).toBe('Build agents.');
  });
  it('stores domestic cities without province prefixes while filtering unknown and foreign locations (AUTO-008)', async () => {
    const fixture = await setup();
    fixture.scenario.jobs = ['嘉兴', '佛山', '柳州', '未知市', '东京'].map((location, index) => ({
      id: `region-${String(index)}`,
      title: '合成研发岗位',
      description: '合成岗位职责与要求',
      locations: [location],
    }));
    expect(await run(fixture)).toMatchObject({
      status: 'succeeded',
      stats: { discovered: 5, created: 3 },
    });
    expect(
      fixture.handle.client
        .prepare('SELECT external_job_id FROM jobs ORDER BY external_job_id')
        .pluck()
        .all(),
    ).toEqual(['region-0', 'region-1', 'region-2']);
  });
  it('reserves the writer before reading jobs so scheduler writes cannot invalidate the sync snapshot', async () => {
    const fixture = await setup();
    const scheduler = openSqliteDatabase({ dataRoot: fixture.root.path, busyTimeoutMs: 0 });
    let competingWrite: unknown;
    let attempted = false;
    try {
      // 1、在同一短事务的读取与写入之间模拟另一连接提交，稳定重现 WAL 快照升级竞争。
      fixture.uow.run(({ jobs }) => {
        const findCurrent = jobs.findCurrent.bind(jobs);
        vi.spyOn(jobs, 'findCurrent').mockImplementation((identity) => {
          const current = findCurrent(identity);
          if (!attempted) {
            attempted = true;
            try {
              scheduler.client.prepare('UPDATE companies SET updated_at = updated_at + 1').run();
            } catch (error) {
              competingWrite = error;
            }
          }
          return current;
        });
      });
      // 2、业务事务先取得写入权，竞争者退避；同步不应留下半截统计或通用失败。
      expect(await run(fixture)).toMatchObject({
        status: 'succeeded',
        stats: { discovered: 3, created: 3 },
      });
      expect(attempted).toBe(true);
      expect(competingWrite).toMatchObject({ code: 'SQLITE_BUSY' });
      scheduler.client.prepare('UPDATE companies SET updated_at = updated_at + 1').run();
    } finally {
      scheduler.close();
    }
  });

  it('exposes scorable job IDs for partial runs with completed discoveries', async () => {
    const fixture = await setup();
    fixture.scenario.throwAfter = 1;
    const result = await run(fixture);
    expect(result).toMatchObject({ status: 'partial', scorableJobIds: [expect.any(String)] });
  });

  it('separates source publication, content changes and observations through lifecycle transitions', async () => {
    const fixture = await setup();
    const original = fixture.scenario.jobs[0];
    if (!original) throw new Error('Missing fixture job');
    fixture.scenario.jobs = [{ ...original, publishedAt: utcInstant(100) }];
    const dates = fixture.handle.client.prepare(
      'SELECT updated_at, last_seen_at, published_at, status, missing_count FROM jobs',
    );
    await run(fixture);
    await run(fixture);
    expect(dates.get()).toMatchObject({
      updated_at: 1000,
      last_seen_at: 2000,
      published_at: 100,
      status: 'active',
    });
    const published = { ...original, publishedAt: utcInstant(200) };
    fixture.scenario.jobs = [published];
    await run(fixture);
    expect(dates.get()).toMatchObject({ updated_at: 3000, published_at: 200 });
    const changed = { ...published, description: 'New content.' };
    fixture.scenario.jobs = [changed];
    await run(fixture);
    const content = { updated_at: 4000, published_at: 200 };
    expect(dates.get()).toMatchObject(content);
    // 连续缺失、恢复和解析隔离都只改变观察信息。
    fixture.scenario.jobs = [];
    expect(await run(fixture)).toMatchObject({ stats: { staled: 1 } });
    expect(dates.get()).toMatchObject({ ...content, status: 'stale' });
    expect(await run(fixture)).toMatchObject({ stats: { closed: 1 } });
    expect(dates.get()).toMatchObject({ ...content, status: 'closed' });
    fixture.scenario.jobs = [changed];
    expect(await run(fixture)).toMatchObject({ stats: { restored: 1, unchanged: 1 } });
    const active = { ...content, status: 'active', missing_count: 0 };
    expect(dates.get()).toEqual({ ...active, last_seen_at: 7000 });
    fixture.scenario.jobs = [{ ...changed, failNormalize: true }];
    await run(fixture);
    expect(dates.get()).toEqual({ ...active, last_seen_at: 8000 });
  });

  it('retires old content and dependent results atomically', async () => {
    const fixture = await setup();
    const db = fixture.handle.client;
    await run(fixture);
    const old = fixture.row(
      "SELECT content_id AS id,id AS job_id FROM jobs WHERE external_job_id='job-1'",
    ) as { id: string; job_id: string };
    db.exec(`
      INSERT INTO candidate_profiles (id, name, created_at, updated_at) VALUES ('p', 'Fixture', 1, 1);
      INSERT INTO profile_versions (id,profile_id,version_no,content_hash,is_current,created_at)
        VALUES ('pv','p',1,'profile-hash',1,1);

      INSERT INTO agent_runs (id, agent_key, definition_hash, model_config_hash, input_hash, cache_key, status, output_json, started_at)
        VALUES ('agent', 'fixture', 'definition', 'config', 'input', 'cache', 'succeeded', '{}', 1);
    `);
    db.prepare(
      `INSERT INTO job_metadata(id,job_id,name,value,created_at,updated_at) VALUES ( 'enrichment',(SELECT id FROM jobs WHERE content_id=?),'enrichment',json_object('content_id',?,'agent_run_id','agent','schema','1','content_hash','enrichment-hash','result',json('{}')),1,1 )`,
    ).run(old.id, old.id);
    db.prepare(
      `INSERT INTO job_metadata(id,job_id,name,value,created_at,updated_at) VALUES ( 'score',(SELECT id FROM jobs WHERE content_id=?),'match_result',json_object('content_id',?,'profile_version_id','pv','enrichment_id','enrichment','rules_hash','fixture','filter_status','eligible','total_score',80,'input_hash','score-hash','components',json('[]'),'risk_results',json('[]'),'unknown_rules',json('[]'),'model',NULL),1,1 )`,
    ).run(old.id, old.id);
    db.exec(
      `INSERT INTO job_metadata(id,job_id,name,value,created_at,updated_at) VALUES ( 'advice',(SELECT job_id FROM job_metadata WHERE id='score'),'match_advice',json_object('match_result_id','score','agent_run_id','agent','schema','1','content_hash','advice-hash','result',json('{}')),1,1 )`,
    );
    for (const [id, type, payload, status] of [
      ['pending-score', 'match.score-job', { jobRevisionId: old.id }, 'pending'],
      ['running-advice', 'match.advise', { matchResultId: 'score' }, 'running'],
    ] as const)
      db.prepare(
        `INSERT INTO tasks (id, task_type, private_state, status, idempotency_key, available_at, created_at)
      VALUES (?, ?, ?, ?, ?, 1, 1)`,
      ).run(id, type, JSON.stringify(payload), status, id);
    // 1、相同内容重放不得删除有效结果。
    await run(fixture);
    expect(fixture.value('SELECT count(*) FROM job_metadata')).toBe(3);
    const first = fixture.scenario.jobs[0];
    if (!first) throw new Error('Missing fixture job');
    fixture.scenario.jobs[0] = { ...first, description: 'Updated requirements' };
    await run(fixture);
    // 2、职位保持原身份，但旧内容的三类元数据及未完成任务一并失效。
    expect(
      fixture.value(
        'SELECT description FROM jobs WHERE id=? AND content_id<>?',
        old.job_id,
        old.id,
      ),
    ).toBe('Updated requirements');
    expect(fixture.value('SELECT count(*) FROM job_metadata')).toBe(0);
    expect(fixture.value('SELECT count(*) FROM job_observations WHERE job_id=?', old.job_id)).toBe(
      3,
    );
    expect(
      fixture.value(
        "SELECT count(*) FROM tasks WHERE id IN ('pending-score','running-advice') AND status='cancelled'",
      ),
    ).toBe(2);
    // 3、旧任务即使晚到，也不能把旧内容的评分写回。
    expect(() =>
      db
        .prepare(
          `INSERT INTO job_metadata(id,job_id,name,value,created_at,updated_at) VALUES ( 'late',(SELECT id FROM jobs WHERE content_id=?),'match_result',json_object('content_id',?,'profile_version_id','pv','enrichment_id',NULL,'rules_hash','fixture','filter_status','eligible','total_score',80,'input_hash','late-hash','components',json('[]'),'risk_results',json('[]'),'unknown_rules',json('[]'),'model',NULL),3,3 )`,
        )
        .run(old.id, old.id),
    ).toThrow(/NOT NULL/);
    expect(db.pragma('foreign_key_check')).toEqual([]);
  });

  it('reuses validated required details after interruption, including filtered jobs, but expires them', async () => {
    const fixture = await setup({ requiredDetails: true, rejectAllJobs: true });
    fixture.scenario.throwAfter = 2;
    expect(await run(fixture)).toMatchObject({ status: 'partial' });
    expect(fixture.scenario.detailFetches).toBe(2);
    fixture.scenario.throwAfter = null;
    expect(await run(fixture, 'retry')).toMatchObject({
      status: 'succeeded',
      stats: { skippedOutOfScope: 3 },
    });
    expect(fixture.scenario.detailFetches).toBe(3);
    const first = fixture.scenario.jobs[0];
    if (!first) throw new Error('Missing fixture job');
    fixture.scenario.jobs[0] = { ...first, token: 'changed' };
    await run(fixture);
    expect(fixture.scenario.detailFetches).toBe(4);
    fixture.handle.client.prepare("UPDATE source_job_details SET adapter_version = 'old'").run();
    await run(fixture);
    expect(fixture.scenario.detailFetches).toBe(7);
    // 每轮结束测试时钟自动前进一秒，复用后到期时刻必须仍以最后一次真实读取为准。
    fixture.clock.advance(6 * 60 * 60_000 - 2_000);
    await run(fixture);
    expect(fixture.scenario.detailFetches).toBe(7);
    await run(fixture);
    expect(fixture.scenario.detailFetches).toBe(10);
  });

  it('明确境外时跳过详情，修改时间变化和跨日缓存到期均重新抓取', async () => {
    const f = await setup({ requiredDetails: true });
    f.scenario.useListEvidence = true;
    f.scenario.jobs = f.scenario.jobs.map((job, index) => ({
      ...job,
      locations: index === 0 ? ['美国'] : index === 1 ? [] : ['上海'],
      token: 'first',
    }));
    await run(f);
    expect(f.scenario.detailFetches).toBe(2);
    f.clock.advance(24 * 60 * 60_000);
    await run(f);
    expect(f.scenario.detailFetches).toBe(2);
    f.scenario.jobs = f.scenario.jobs.map((j, i) => (i === 2 ? { ...j, token: 'changed' } : j));
    await run(f);
    expect(f.scenario.detailFetches).toBe(3);
    f.clock.advance(12 * 60 * 60_000);
    await run(f);
    expect(f.scenario.detailFetches).toBe(4);
  });

  it('必需详情限流立即停止，只有已提交职位进入待评分集合', async ({ signal }) => {
    const fixture = await setup({ requiredDetails: true });
    const error = new SourceError('rate_limited', 'Wait', { retryAfterAt: 5000 });
    fixture.scenario.detailError = (id) => (id === 'job-2' ? error : undefined);
    const changed: string[] = [];
    const result = await fixture.service.run(
      {
        sourceId,
        trigger: 'manual',
        onCommittedJob: (id) => {
          changed.push(id);
        },
      },
      signal,
    );
    expect(result).toMatchObject({
      status: 'partial',
      coverage: 'partial',
      errorCategory: 'rate_limited',
      failureCause: error,
      stats: { created: 1, isolated: 0 },
    });
    expect(fixture.scenario.detailFetches).toBe(2);
    expect(changed).toHaveLength(1);
    expect(result).toMatchObject({ scorableJobIds: changed });
    expect(count(fixture.handle, 'jobs')).toBe(1);
    delete fixture.scenario.detailError;
    expect(await run(fixture)).toMatchObject({
      status: 'succeeded',
      stats: { unchanged: 1, created: 2 },
    });
  });

  it('接口缺失和其他职位的关闭证据不得关闭当前职位', async () => {
    const fixture = await setup({ requiredDetails: true });
    await run(fixture);
    fixture.clock.advance(6 * 60 * 60_000);
    fixture.scenario.detailError = (id) =>
      new SourceError('not_found', 'Unavailable', id === 'job-1' ? {} : { closedJobId: 'job-3' });
    expect(await run(fixture)).toMatchObject({ stats: { closed: 1, isolated: 2, unchanged: 1 } });
    expect(
      fixture.handle.client
        .prepare('SELECT status FROM jobs ORDER BY external_job_id')
        .pluck()
        .all(),
    ).toEqual(['active', 'active', 'closed']);
    const failures = fixture.handle.client
      .prepare(
        "SELECT json_extract(payload_json,'$.stage') FROM events WHERE event_type='sync.item.failed'",
      )
      .pluck()
      .all();
    expect(failures).toEqual(['detail', 'detail']);
  });

  it('does not cache invalid required details or record cancellation as an isolated item', async () => {
    const fixture = await setup({ requiredDetails: true });
    const first = fixture.scenario.jobs[0];
    if (!first) throw new Error('Missing fixture job');
    fixture.scenario.jobs[0] = { ...first, failNormalize: true };
    expect(await run(fixture)).toMatchObject({ stats: { isolated: 1 } });
    expect(count(fixture.handle, 'source_job_details')).toBe(2);
    const controller = new AbortController();
    const registry = new AdapterRegistry();
    const adapter = fixtureAdapter(fixture.scenario, false, true);
    registry.register({
      ...adapter,
      fetchDetail: () => {
        controller.abort();
        throw new SourceError('temporary', 'Cancelled fixture');
      },
    });
    const service = new JobSyncService({
      uow: fixture.uow,
      registry,
      http: unusedHttp,
      clock: fixture.clock,
      ids: fixture.ids,
      options: { normalizerVersion: 'normalize-v1' },
    });
    expect(await service.run({ sourceId, trigger: 'retry' }, controller.signal)).toMatchObject({
      status: 'cancelled',
      stats: { isolated: 0 },
    });
  });

  it('persists throttled progress before completion without overwriting a finished run', async () => {
    const fixture = await setup();
    const snapshots: number[] = [];
    const repository = fixture.uow.run(({ sync }) => sync);
    const original = repository.recordProgress.bind(repository);
    const spy = vi.spyOn(repository, 'recordProgress').mockImplementation((runId, stats) => {
      original(runId, stats);
      const row = fixture.row(
        `SELECT status, stats_json FROM ${scanTaskProjection} WHERE id = ?`,
        runId,
      ) as { status: string; stats_json: string };
      expect(row.status).toBe('running');
      snapshots.push((JSON.parse(row.stats_json) as { discovered: number }).discovered);
    });
    const result = await run(fixture);
    expect(snapshots).toEqual([1]);
    spy.mockRestore();
    if (result.kind !== 'completed') throw new Error('Expected completion');
    original(result.runId, { ...result.stats, discovered: 0 });
    const row = fixture.value(
      `SELECT stats_json FROM ${scanTaskProjection} WHERE id = ?`,
      result.runId,
    ) as string;
    expect(JSON.parse(row)).toMatchObject({ discovered: 3 });
  });

  it('keeps complete runs healthy when jobs are intentionally filtered out', async () => {
    const fixture = await setup({ rejectAllJobs: true, deferredDetails: true });
    const result = await run(fixture);
    expect(result).toMatchObject({
      status: 'succeeded',
      coverage: 'complete',
      stats: { discovered: 3, skippedOutOfScope: 3, created: 0 },
    });
    expect(
      fixture.row(
        'SELECT health_status, consecutive_failures FROM job_sources WHERE id = ?',
        sourceId,
      ),
    ).toMatchObject({ health_status: 'healthy', consecutive_failures: 0 });
    expect(count(fixture.handle, 'tasks')).toBe(0);
  });

  it('同步期间最后一个所属行业停用时保留列表结果，恢复后再补抓详情', async ({ signal }) => {
    const blocked = new Set<string>();
    const fixture = await setup({ deferredDetails: true, blockedSources: () => blocked });
    const result = await fixture.service.run(
      {
        sourceId,
        trigger: 'manual',
        // 1、职位提交后改变扩展准入，启动时的来源快照已过期。
        onCommittedJob: () => blocked.add(sourceId),
      },
      signal,
    );
    expect(result).toMatchObject({
      status: 'succeeded',
      stats: { created: 3, followupEnqueued: 0 },
    });
    expect(count(fixture.handle, 'jobs')).toBe(3);
    expect(count(fixture.handle, 'tasks')).toBe(0);

    // 2、重新启用后，列表未变也应能为缺少详情的职位派发同一批任务。
    blocked.clear();
    fixture.clock.advance();
    expect(await run(fixture)).toMatchObject({
      status: 'succeeded',
      stats: { unchanged: 3, followupEnqueued: 1 },
    });
    expect(count(fixture.handle, 'tasks')).toBe(1);
  });

  it('defers detail requests and keeps detail failures out of source health', async ({
    signal,
  }) => {
    const fixture = await setup({ deferredDetails: true });
    const result = await run(fixture);
    expect(result).toMatchObject({
      status: 'succeeded',
      stats: { created: 3, followupEnqueued: 1 },
    });
    expect(fixture.scenario.detailFetches).toBe(0);
    expect(count(fixture.handle, 'tasks')).toBe(1);

    const { details } = fixture;
    const items = fixture.commands();
    const command = (index: number): JobDetailCommand => {
      const item = items[index];
      if (!item) throw new Error('Missing item');
      return item;
    };

    await details.run(command(0), signal);
    expect(count(fixture.handle, 'jobs')).toBe(3);
    expect(count(fixture.handle, 'source_job_details')).toBe(1);
    // 1、详情补全属于内容变化，但不改写列表观察时间或虚构来源发布时间。
    expect(
      fixture.row(
        "SELECT updated_at, last_seen_at, published_at FROM jobs WHERE external_job_id = 'job-1'",
      ),
    ).toEqual({ updated_at: 2_000, last_seen_at: 1_000, published_at: null });
    fixture.clock.advance();
    await details.run(command(0), signal);
    expect(fixture.value("SELECT updated_at FROM jobs WHERE external_job_id = 'job-1'")).toBe(
      2_000,
    );

    const abort = new AbortController();
    fixture.scenario.detailError = () => {
      abort.abort();
      return new SourceError('temporary', 'Cancelled');
    };
    await expect(details.run(command(1), abort.signal)).rejects.toThrow();
    expect(count(fixture.handle, 'source_job_details')).toBe(1);
    delete fixture.scenario.detailError;
    fixture.scenario.detailFailure = true;
    await expect(details.run(command(1), signal)).rejects.toMatchObject({
      category: 'temporary',
    });
    expect(
      fixture.row(
        'SELECT health_status, consecutive_failures FROM job_sources WHERE id = ?',
        sourceId,
      ),
    ).toMatchObject({ health_status: 'healthy', consecutive_failures: 0 });
    expect(fixture.value("SELECT count(*) FROM source_job_details WHERE status = 'failed'")).toBe(
      1,
    );

    // 2、重试取得同一职位的关闭证据，清理临时失败且不改写上次观察。其他 ID 不得误关。
    const target = command(1);
    fixture.scenario.detailError = () =>
      new SourceError('not_found', '下架', { closedJobId: 'other' });
    await expect(details.run(target, signal)).rejects.toMatchObject({
      category: 'not_found',
    });
    fixture.scenario.detailError = (closedJobId) =>
      new SourceError('not_found', '下架', { closedJobId });
    expect(await details.run(target, signal)).toBe('closed');
    const db = fixture.handle.client;
    expect(
      db
        .prepare(
          'SELECT status, last_seen_at, source_payload_hash FROM jobs WHERE external_job_id=?',
        )
        .get(target.discovered.externalJobId),
    ).toEqual({ status: 'closed', last_seen_at: 1_000, source_payload_hash: null });
    expect(
      db.prepare("SELECT count(*) FROM source_job_details WHERE status='failed'").pluck().get(),
    ).toBe(0);
    expect(
      db
        .prepare(
          "SELECT count(*) FROM events WHERE event_type='job.status.changed' AND json_extract(payload_json,'$.reasonCode')='explicitly_closed'",
        )
        .pluck()
        .get(),
    ).toBe(1);
  });

  it.each([6, 36])('延后详情满 %i 小时才重新入队，刷新期间保留上次成功正文', async (hours) => {
    const f = await setup({ deferredDetails: true });
    f.scenario.useListEvidence = true;
    f.scenario.jobs = [
      {
        id: 'job-1',
        title: '研发工程师',
        description: '列表摘要',
        ...(hours === 36 ? { token: 'unchanged' } : {}),
      },
    ];
    await run(f);
    const db = f.handle.client;
    const item = f.commands()[0];
    if (!item) throw new Error('缺少初次详情任务');
    await f.details.run(item, new AbortController().signal);
    db.prepare(
      "UPDATE tasks SET status='succeeded', finished_at=? WHERE task_type='source.job-detail'",
    ).run(f.clock.now());
    // 2、到期前一秒的观察不续期，下一轮准时派发，列表同步自身不抓取详情。
    f.clock.advance(hours * 3_600_000 - 1000);
    expect(await run(f)).toMatchObject({ stats: { followupEnqueued: 0 } });
    expect(await run(f)).toMatchObject({ stats: { followupEnqueued: 1 } });
    expect(f.scenario.detailFetches).toBe(1);
    expect(db.prepare('SELECT description FROM jobs').pluck().get()).toBe('Detailed job-1.');
  });

  it('replaces current content and preserves the last successful detail cache', async ({
    signal,
  }) => {
    const fixture = await setup({ deferredDetails: true });
    await run(fixture);
    const { details } = fixture;
    const detailCommand = (): JobDetailCommand => {
      const item = fixture.commands().findLast((item) => item.discovered.externalJobId === 'job-1');
      if (!item) throw new Error('缺少 job-1 详情任务');
      return item;
    };
    await details.run(detailCommand(), signal);
    expect(count(fixture.handle, 'jobs')).toBe(3);

    fixture.handle.client
      .prepare('DELETE FROM source_job_details WHERE source_id = ? AND external_job_id = ?')
      .run(sourceId, 'job-1');
    const first = fixture.scenario.jobs[0];
    if (!first) throw new Error('Fixture job-1 is missing.');
    fixture.scenario.jobs[0] = { ...first, token: 'new-list-payload' };
    await run(fixture);
    expect(count(fixture.handle, 'jobs')).toBe(3);

    await details.run(detailCommand(), signal);
    expect(count(fixture.handle, 'jobs')).toBe(3);
    expect(
      fixture.value("SELECT status FROM source_job_details WHERE external_job_id = 'job-1'"),
    ).toBe('succeeded');

    fixture.scenario.detailFailure = true;
    await expect(details.run(detailCommand(), signal)).rejects.toMatchObject({
      category: 'temporary',
    });
    expect(
      fixture.row(
        "SELECT status, detail_json FROM source_job_details WHERE external_job_id = 'job-1'",
      ),
    ).toMatchObject({ status: 'succeeded' });
  });

  it('首轮直接请求并集，切换方向立即生效，受限轮次始终不累计缺失', async () => {
    const target: { family: '研发' | '产品' } = { family: '研发' };
    let enabled = true;
    const f = await setup({ requiredDetails: true, target, categoryFilterEnabled: () => enabled });
    f.scenario.jobs = [
      {
        id: 'a',
        title: '算法工程师',
        description: 'a',
        family: '研发',
        direction: '1',
        locations: ['深圳'],
      },
      {
        id: 'b',
        title: '后端工程师',
        description: 'b',
        family: '研发',
        direction: '4',
        locations: ['北京'],
      },
      { id: 'c', title: '产品经理', description: 'c', family: '产品', direction: '3' },
      { id: 'd', title: '产品经理', description: 'd', family: '产品', direction: '1' },
    ];
    await expect(run(f)).resolves.toMatchObject({ stats: { created: 2, skippedOutOfScope: 1 } });
    expect(f.scenario.detailFetches).toBe(2);
    f.scenario.jobs.shift();
    for (let i = 0; i < 2; i++) {
      await expect(run(f)).resolves.toMatchObject({
        status: 'succeeded',
        stats: { discovered: 2, skippedOutOfScope: 1, staled: 0, closed: 0 },
      });
    }
    const read = f.handle.client.prepare(
      "SELECT missing_count FROM jobs WHERE external_job_id='a'",
    );
    expect(read.get()).toEqual({ missing_count: 0 });
    f.clock.advance(73 * 60 * 60_000);
    await run(f);
    expect(read.get()).toEqual({ missing_count: 0 });
    target.family = '产品';
    await expect(run(f)).resolves.toMatchObject({ stats: { created: 2, skippedOutOfScope: 0 } });
    expect(f.scenario.filters).toEqual([
      ['1', '4'],
      ['1', '4'],
      ['1', '4'],
      ['1', '4'],
      ['1', '3'],
    ]);
    expect(f.row("SELECT missing_count FROM jobs WHERE external_job_id='b'")).toEqual({
      missing_count: 0,
    });
    enabled = false;
    await expect(run(f)).resolves.toMatchObject({ stats: { discovered: 3, skippedOutOfScope: 1 } });
    expect(f.scenario.filters?.at(-1)).toEqual([]);
    expect(read.get()).toEqual({ missing_count: 1 });
  });

  it('默认全量读取官网列表，保留本地岗位筛选', async () => {
    const f = await setup({ target: { family: '研发' } });
    f.scenario.jobs = [
      { id: 'a', title: '算法工程师', description: 'a', direction: '1', family: '研发' },
      { id: 'b', title: '产品经理', description: 'b', direction: '3', family: '产品' },
    ];
    await expect(run(f)).resolves.toMatchObject({
      stats: { discovered: 2, created: 1, skippedOutOfScope: 1 },
    });
    expect(f.scenario.filters).toEqual([[]]);
  });

  it('单选协议无法表示多个分类时始终全量', async () => {
    const f = await setup({
      target: { family: '研发' },
      singleCategoryOnly: true,
      categoryFilterEnabled: () => true,
    });
    await run(f);
    await run(f);
    expect(f.scenario.filters).toEqual([[], []]);
  });

  it('空结果不反查，保留已入库职位，未知列表方向继续取详情', async () => {
    const f = await setup({
      requiredDetails: true,
      target: { family: '研发' },
      categoryFilterEnabled: () => true,
    });
    f.scenario.jobs = [
      { id: 'a', title: '算法工程师', description: 'a', direction: '1' },
      { id: 'b', title: '产品经理', description: 'b', direction: '2', family: '产品' },
    ];
    await run(f);
    expect(f.scenario.detailFetches).toBe(1);
    f.scenario.jobs = [{ id: 'a', title: '算法工程师', description: 'a', direction: '9' }];
    await expect(run(f)).resolves.toMatchObject({ stats: { discovered: 0, staled: 0 } });
    expect(f.scenario.filters).toEqual([
      ['1', '4'],
      ['1', '4'],
    ]);
    expect(f.row("SELECT missing_count FROM jobs WHERE external_job_id='a'")).toEqual({
      missing_count: 0,
    });
  });

  it('observes empty official bodies without writing content or masking other missing jobs', async () => {
    const fixture = await setup();
    await run(fixture);
    const db = fixture.handle.client;
    const readJob = db.prepare(
      'SELECT description, last_seen_at, missing_count, source_payload_hash FROM jobs WHERE external_job_id = ?',
    );
    const old = readJob.get('job-1') as { description: string };
    fixture.clock.advance();
    fixture.scenario.jobs = [
      { id: 'job-1', title: '仍在招聘', description: '', missingOfficialBody: true },
      { id: 'job-new', title: '未提供正文', description: '', missingOfficialBody: true },
    ];
    const observedAt = fixture.clock.now();
    await expect(run(fixture)).resolves.toMatchObject({
      status: 'succeeded',
      coverage: 'complete',
      scorableJobIds: [],
      stats: { discovered: 2, skippedMissingOfficialBody: 2, created: 0, revised: 0, isolated: 0 },
    });
    expect(readJob.get('job-1')).toEqual({
      description: old.description,
      last_seen_at: observedAt,
      missing_count: 0,
      source_payload_hash: null,
    });
    expect(readJob.get('job-2')).toMatchObject({ missing_count: 1 });
    expect(readJob.get('job-new')).toBeUndefined();

    // 连续两轮缺正文仍保护已见职位，真正消失的职位则按阈值关闭。
    fixture.clock.advance();
    await expect(run(fixture)).resolves.toMatchObject({
      status: 'succeeded',
      stats: { skippedMissingOfficialBody: 2 },
    });
    expect(readJob.get('job-1')).toMatchObject({ missing_count: 0, description: old.description });
    expect(
      db.prepare("SELECT status FROM jobs WHERE external_job_id = 'job-2'").pluck().get(),
    ).toBe('closed');
    expect(
      db
        .prepare('SELECT health_status, consecutive_failures FROM job_sources WHERE id = ?')
        .get(sourceId),
    ).toEqual({
      health_status: 'healthy',
      consecutive_failures: 0,
    });
  });

  it('retains the previous content when verified details are empty or placeholders', async () => {
    const fixture = await setup({ requiredDetails: true });
    await run(fixture);
    const read = fixture.handle.client.prepare(
      'SELECT description,last_seen_at,missing_count FROM jobs WHERE external_job_id=?',
    );
    fixture.clock.advance();
    fixture.scenario.jobs = [
      { id: 'job-1', title: '已入库的职位', description: '' },
      { id: 'job-new', title: '新增职位', description: '暂无' },
    ];
    const observedAt = fixture.clock.now();
    await expect(run(fixture)).resolves.toMatchObject({
      coverage: 'complete',
      stats: { discovered: 2, skippedMissingOfficialBody: 2, created: 0, revised: 0, isolated: 0 },
    });
    expect(read.get('job-1')).toEqual({
      description: 'Detailed job-1.',
      last_seen_at: observedAt,
      missing_count: 0,
    });
    expect(read.get('job-new')).toBeUndefined();
  });

  it('streams a first run, replays idempotently and revises only changed content', async () => {
    const fixture = await setup();
    const first = await run(fixture);
    expect(first).toMatchObject({
      kind: 'completed',
      status: 'succeeded',
      coverage: 'complete',
      stats: { discovered: 3, created: 3, followupEnqueued: 0 },
    });
    expect(first.kind === 'completed' && first.scorableJobIds).toHaveLength(3);
    expect(count(fixture.handle, 'jobs')).toBe(3);
    expect(count(fixture.handle, 'job_observations')).toBe(3);
    expect(count(fixture.handle, 'tasks')).toBe(0);

    const replay = await run(fixture, 'schedule');
    expect(replay).toMatchObject({
      status: 'succeeded',
      scorableJobIds: [],
      stats: { unchanged: 3, created: 0, revised: 0, followupEnqueued: 0 },
    });
    expect(count(fixture.handle, 'jobs')).toBe(3);
    expect(count(fixture.handle, 'job_observations')).toBe(6);
    expect(count(fixture.handle, 'tasks')).toBe(0);

    const changedJob = fixture.scenario.jobs[0];
    if (!changedJob) throw new Error('Changed fixture job is missing.');
    fixture.scenario.jobs[0] = {
      ...changedJob,
      description: 'Build and evaluate production LLM applications.',
    };
    const jobId = fixture.value("SELECT id FROM jobs WHERE external_job_id='job-1'");
    const changed = await run(fixture);
    expect(changed).toMatchObject({
      status: 'succeeded',
      scorableJobIds: [jobId],
      stats: { unchanged: 2, revised: 1, followupEnqueued: 0 },
    });
    expect(count(fixture.handle, 'jobs')).toBe(3);
    expect(count(fixture.handle, 'tasks')).toBe(0);
    const stats = fixture.value(
      `SELECT stats_json FROM ${scanTaskProjection} ORDER BY rowid DESC LIMIT 1`,
    ) as string;
    const parsed = JSON.parse(stats) as { followupEnqueued?: number };
    expect(parsed.followupEnqueued).toBeUndefined();
  });

  it('连续两次失败才退化，达到异常阈值后可通过完整扫描恢复', async () => {
    const fixture = await setup();
    const health = fixture.handle.client.prepare(
      'SELECT health_status, consecutive_failures FROM job_sources WHERE id = ?',
    );
    fixture.scenario.throwAfter = 2;
    await run(fixture);
    expect(health.get(sourceId)).toEqual({ health_status: 'unknown', consecutive_failures: 1 });
    fixture.scenario.throwAfter = null;
    await run(fixture);
    fixture.scenario.throwAfter = 2;
    for (const [index, status] of ['healthy', 'degraded', 'unhealthy'].entries()) {
      await run(fixture);
      expect(health.get(sourceId)).toEqual({
        health_status: status,
        consecutive_failures: index + 1,
      });
    }
    const abort = new AbortController();
    abort.abort();
    await run(fixture, 'manual', abort.signal);
    expect(health.get(sourceId)).toEqual({ health_status: 'unhealthy', consecutive_failures: 3 });
    fixture.scenario.throwAfter = null;
    await run(fixture);
    expect(health.get(sourceId)).toEqual({ health_status: 'healthy', consecutive_failures: 0 });
  });

  it('does not increase missing counts after pagination failure or cancellation', async () => {
    const fixture = await setup();
    await run(fixture);
    fixture.scenario.throwAfter = 2;
    const partial = await run(fixture);
    expect(partial).toMatchObject({ status: 'partial', coverage: 'partial' });
    expect(fixture.value("SELECT missing_count FROM jobs WHERE external_job_id = 'job-3'")).toBe(0);

    fixture.scenario.throwAfter = null;
    fixture.scenario.cursor = 'must-not-commit';
    const abort = new AbortController();
    abort.abort();
    const cancelled = await run(fixture, 'manual', abort.signal);
    expect(cancelled).toMatchObject({ status: 'cancelled' });
    const lastCursor = fixture.value(
      'SELECT cursor_json FROM job_sources WHERE cursor_json IS NOT NULL LIMIT 1',
    );
    expect(lastCursor).not.toContain('must-not-commit');
  });

  it('isolates a known normalization failure while preserving observation evidence', async () => {
    const fixture = await setup();
    await run(fixture);
    const failingJob = fixture.scenario.jobs[0];
    if (!failingJob) throw new Error('Failing fixture job is missing.');
    fixture.scenario.jobs[0] = { ...failingJob, failNormalize: true };
    const result = await run(fixture);
    expect(result).toMatchObject({
      status: 'succeeded',
      coverage: 'complete',
      stats: { isolated: 1, unchanged: 2 },
    });
    expect(
      fixture.row("SELECT missing_count, status FROM jobs WHERE external_job_id = 'job-1'"),
    ).toMatchObject({ missing_count: 0, status: 'active' });
    expect(count(fixture.handle, 'job_observations')).toBe(6);
    expect(fixture.value("SELECT count(*) FROM events WHERE event_type = 'sync.item.failed'")).toBe(
      1,
    );
  });

  it('stores only source provenance for a large source payload', async () => {
    const fixture = await setup();
    fixture.scenario.jobs = [
      {
        id: 'job-large',
        title: 'Agent Engineer',
        description: 'x'.repeat(1_000),
        token: 'must-never-be-stored',
      },
    ];
    await run(fixture);
    const row = fixture.row(
      `SELECT source_payload_hash, source_url FROM jobs WHERE external_job_id = 'job-large'`,
    ) as { readonly source_payload_hash: string; readonly source_url: string };
    expect(row.source_payload_hash).toBe(contentHash(fixture.scenario.jobs[0]));
    expect(row.source_url).toContain('/job-large');
    expect(count(fixture.handle, 'entities')).toBe(0);
  });

  it('扫描开始时统计清零，租约期内排除并发，过期后接管孤立任务', async () => {
    const fixture = await setup();
    const runId = parseId(fixture.ids.generate(), 'SyncRun');
    const startedAt = fixture.clock.now();
    fixture.uow.run(({ sync }) =>
      sync.startRun({
        id: runId,
        sourceId,
        trigger: 'manual',
        coverage: 'unknown',
        adapterVersion: '1.0.0',
        normalizerVersion: 'normalize-v1',
        syncPolicyVersion: 'v1',
        sourceConfigHash: '0'.repeat(64),
        cursorIn: null,
        startedAt,
      }),
    );

    const diagnostics = new SqliteWebDiagnosticsRepository(fixture.handle.client);
    expect(diagnostics.getTaskDetails([runId], 'detail')[0]?.sourceSync?.run?.stats).toEqual({
      discovered: 0,
      created: 0,
      revised: 0,
      unchanged: 0,
      filtered: 0,
      skippedMissingOfficialBody: 0,
      isolated: 0,
      restored: 0,
      staled: 0,
      closed: 0,
    });
    await expect(run(fixture)).resolves.toEqual({ kind: 'conflict', runId });
    fixture.clock.advance(16 * 60_000);
    await expect(run(fixture)).resolves.toMatchObject({ kind: 'completed', status: 'succeeded' });
    expect(
      fixture.row(`SELECT status, error_category FROM ${scanTaskProjection} WHERE id = ?`, runId),
    ).toMatchObject({ status: 'cancelled', error_category: 'cancelled' });
  });
});
