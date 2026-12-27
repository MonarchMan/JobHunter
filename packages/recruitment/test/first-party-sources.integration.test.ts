import { scanTaskProjection } from '@jobhunter/recruitment/persistence/scan-task-sql';
import { JobSyncService } from '@jobhunter/recruitment/sync/job-sync-service';
import { parseId, utcInstant, SystemIdGenerator } from '@jobhunter/common/domain';
import {
  SourceError,
  type SourcePageCollectionRequest,
  type SourcePageClient,
  type SourceHttpRequest,
} from '@jobhunter/recruitment/source-contracts';
import {
  tencentListResponseSchema,
  mihoyoSites,
  ctripSites,
  didiSites,
  parseDidiPage,
  kuaishouSite,
  type KuaishouKey,
  firstPartyPhysicalSourceCatalog,
  firstPartySourceCatalog,
} from '@jobhunter/recruitment';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { onTestFinished, describe, expect, it, vi } from 'vitest';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import {
  assertSourceCatalogAvailable,
  seedSourceCatalog,
} from '@jobhunter/recruitment/persistence/source-catalog-seed';
import { SqliteSourceManagementRepository } from '../src/persistence/source-management-repository.js';
import { SqliteUnitOfWork } from '@jobhunter/recruitment/persistence/unit-of-work';
import { SqliteWebSourceRepository } from '@jobhunter/recruitment/persistence/web-source-repository';
import { semiconductorIndustryPackage } from '../src/sources/catalog/industries/semiconductor.js';
import { createFirstPartySourceComposition } from '../src/sources/catalog/default-runtime.js';
import { SourceScheduleReconciliationService } from '../src/sync/source-schedule-reconciliation-service.js';

import { readSample, sampleClient } from './sources/offline-http.js';

/** 每个来源独立入库，结束时连同临时数据目录一起释放。 */
async function database(): Promise<ReturnType<typeof openSqliteDatabase>['client']> {
  const root = await createTemporaryDataRoot('jobhunter-first-party-');
  const handle = openSqliteDatabase({ dataRoot: root.path });
  onTestFinished(async () => {
    handle.close();
    await root.cleanup();
  });
  return handle.client;
}

/** 留下已有职位，验证同一官网编号按来源隔离且目录停用不会丢失历史。 */
function insertExistingJob(
  db: Awaited<ReturnType<typeof database>>,
  companyId: string,
  sourceId: string,
  externalId: string,
): void {
  db.prepare(
    `INSERT INTO jobs
       (id, company_id, source_id, external_job_id, title, locations_json, description,
        detail_url, apply_url, status, missing_count, content_hash,
        first_seen_at, last_seen_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, '历史职位','[]','历史正文',
               'https://example.com/detail', 'https://example.com/apply', 'active', 0, 'hash', 1, 1, 1, 1)`,
  ).run(new SystemIdGenerator().generate(), companyId, sourceId, externalId);
}
const clock = { now: () => utcInstant(1_800_000_000_000) };
const succeeded = { kind: 'completed', status: 'succeeded', coverage: 'complete' };

/** 仅注入当前来源的测试数据，经过真实注册表、任务同步服务和 SQLite 事务。 */
async function syncCase(
  key: string,
  ports: {
    reply?: (request: SourceHttpRequest) => unknown;
    collect?: NonNullable<SourcePageClient['collect']>;
  },
): Promise<{
  db: Awaited<ReturnType<typeof database>>;
  sourceId: string;
  run: (signal?: AbortSignal) => ReturnType<JobSyncService['run']>;
  created: () => Promise<void>;
  protectedJob: (id: string, partial?: boolean) => Promise<void>;
}> {
  const db = await database();
  const row = firstPartySourceCatalog.find((entry) =>
    entry.sources.some((s) => s.adapterKey === key),
  );
  const source = row?.sources.find((s) => s.adapterKey === key);
  if (!row || !source) throw new Error('缺少测试来源 ' + key);
  seedSourceCatalog(db, [row], { now: 1 });
  db.prepare('UPDATE source_channels SET enabled=1 WHERE id=?').run(row.channel.id);
  // 实验性入口只在本用例明确启用，默认状态由目录契约单独校验。
  if (key === 'didi.campus.elite')
    db.prepare('UPDATE job_sources SET enabled=1 WHERE id=?').run(source.id);
  const sourceId = parseId(source.id, 'JobSource');
  const service = new JobSyncService({
    uow: new SqliteUnitOfWork(db),
    registry: createFirstPartySourceComposition().registry,
    http: sampleClient(
      ports.reply ??
        (() => {
          throw new Error('意外的 HTTP 请求');
        }),
    ),
    ...(ports.collect
      ? {
          page: {
            snapshot: () => Promise.reject(new Error('意外的页面导航')),
            collect: ports.collect,
          },
        }
      : {}),
    clock,
    ids: new SystemIdGenerator(),
    options: { normalizerVersion: 'normalize-v1' },
  });
  const run = (signal = new AbortController().signal): ReturnType<JobSyncService['run']> =>
    service.run({ sourceId, trigger: 'manual' }, signal);
  /** 参考总数偏高和部分覆盖均不能导致真实职位提前下线。 */
  async function protectedJob(externalId: string, partial = false): Promise<void> {
    await expect(run()).resolves.toMatchObject(
      partial ? { kind: 'completed', status: 'partial', coverage: 'partial' } : succeeded,
    );
    expect(
      db.prepare('SELECT source_id,external_job_id,status,missing_count FROM jobs').all(),
    ).toEqual([
      { source_id: sourceId, external_job_id: externalId, status: 'active', missing_count: 0 },
    ]);
  }
  const created = (): Promise<void> =>
    expect(run()).resolves.toMatchObject({ ...succeeded, stats: { created: 1, isolated: 0 } });
  return { db, sourceId, run, created, protectedJob };
}

describe('first-party source seed and sync', () => {
  it.each(['mihoyo.social', 'mihoyo.intern', 'mihoyo.campus'] as const)(
    '%s 详情失败不入库，补齐正文后保留短页中的职位',
    async (key) => {
      const fixture = (await readSample('mihoyo/jobs.json')) as Record<string, { id: string }>;
      const job = fixture[mihoyoSites[key].channel];
      if (!job) throw new Error('Missing Mihoyo fixture.');

      let detailFailure = true;
      let empty = false;
      const { db, run, created, protectedJob } = await syncCase(key, {
        reply: ({ url }) => {
          const detail = url.endsWith('/info');
          if (detail && detailFailure) throw new Error('Synthetic detail failure');
          const body = key === 'mihoyo.intern' ? { ...job, jobRequire: '' } : job;
          return {
            code: 0,
            success: true,
            data: detail ? body : { total: 1, pageNo: 1, pageSize: 100, list: empty ? [] : [job] },
          };
        },
      });
      await run();
      expect(db.prepare('SELECT count(*) FROM jobs').pluck().get()).toBe(0);
      detailFailure = false;
      await created();
      empty = true;
      await protectedJob(job.id);
    },
  );

  it.each(['campus', 'intern'] as const)(
    'bilibili.%s 列表正文入库，空尾页不增加缺失计数',
    async (channel) => {
      const job = (await readSample('bilibili/' + channel + '/job.json')) as { id: number };
      let empty = false;
      const { created, protectedJob } = await syncCase('bilibili.' + channel, {
        collect: ({ url }) =>
          Promise.resolve({
            coverage: 'complete',
            pages: [{ page: 1, url, total: 1, capturedAt: 0, records: empty ? [] : [job] }],
          }),
      });
      await created();
      empty = true;
      await protectedJob(String(job.id));
    },
  );

  it.each(['ctrip.social', 'ctrip.intern', 'ctrip.campus'] as const)(
    '%s 列表正文入库，空尾页不增加缺失计数',
    async (key) => {
      const fixture = (await readSample('ctrip/jobs.json')) as Record<string, { fromId: string }>;
      const job = fixture[ctripSites[key].channel];
      if (!job) throw new Error('Missing Ctrip fixture.');

      let empty = false;
      const { created, protectedJob } = await syncCase(key, {
        reply: () => ({
          retCode: '201',
          retValue: { total: 1, recruitJobAdList: empty ? [] : [job] },
        }),
      });
      await created();
      empty = true;
      await protectedJob(job.fromId);
    },
  );

  it.each([
    'kuaishou.social',
    'kuaishou.intern',
    'kuaishou.intern.campus',
    'kuaishou.campus',
  ] as const)('%s 部分覆盖不增加缺失计数', async (key: KuaishouKey) => {
    const site = kuaishouSite(key);
    const job = {
      id: '900000001',
      name: '测试岗位',
      description: '测试职责',
      positionDemand: '测试要求',
      positionNatureCode: site.nature,
      recruitProjectCode: site.campus ? 'schoolr' : 'socialr',
      ...(site.campus ? { recruitSubProjectCode: 'synthetic-current-project' } : {}),
      locations: ['北京'],
      experienceText: null,
      categoryName: null,
    };
    let partial = false;
    const { created, protectedJob } = await syncCase(key, {
      collect: () =>
        Promise.resolve({
          coverage: partial ? 'partial' : 'complete',
          pages: [
            { page: 1, url: site.entry, total: 1, capturedAt: 0, records: partial ? [] : [job] },
          ],
        }),
    });
    await created();
    partial = true;
    await protectedJob(job.id, true);
  });

  it.each(['didi.social', 'didi.intern', 'didi.campus', 'didi.campus.elite'] as const)(
    '%s 区分详情失败、取消和部分覆盖，保护已有职位',
    async (key) => {
      const fixture = (await readSample('didi/jobs.json')) as {
        socialList: unknown;
        socialDetail: unknown;
        intern: Record<string, unknown>;
        campus: Record<string, unknown>;
      };
      const job = parseDidiPage(
        key === 'didi.social'
          ? fixture.socialList
          : {
              jobStats: { orgId: 'didiglobal', total: 1 },
              jobs: [key === 'didi.intern' ? fixture.intern : fixture.campus],
            },
        key,
      ).records[0];
      if (!job) throw new Error('Missing Didi fixture.');
      let partial = false;
      let detailFailure = false;
      let blocked = false;
      let cancel: AbortController | undefined;
      const scopes: SourcePageCollectionRequest['syncScope'][] = [];

      const { db, run, created, protectedJob } = await syncCase(key, {
        reply: (request) => {
          if (detailFailure && request.url.includes('/view/'))
            throw new Error('Synthetic detail failure.');
          return request.url.includes('/view/')
            ? fixture.socialDetail
            : partial
              ? { meta: { code: 0 }, data: { total: 1, page: 1, size: 100, items: [] } }
              : fixture.socialList;
        },
        collect: (request) => {
          scopes.push(request.syncScope);
          if (request.responseShape === 'didi-moka-detail') cancel?.abort();
          if (blocked && request.responseShape === 'didi-moka-detail')
            return Promise.reject(new SourceError('access_blocked', 'Moka 拒绝访问。'));
          if (detailFailure && request.responseShape === 'didi-moka-detail')
            return Promise.reject(new Error('Synthetic detail failure.'));
          return Promise.resolve({
            coverage: partial ? 'partial' : 'complete',
            pages: [
              {
                page: 1,
                url: didiSites[key].entry,
                total: partial && key === 'didi.intern' ? 3 : 1,
                capturedAt: 0,
                records: partial
                  ? key === 'didi.intern'
                    ? parseDidiPage(
                        {
                          jobStats: { orgId: 'didiglobal', total: 3 },
                          jobs: [
                            { ...fixture.intern, commitment: '全职' },
                            {
                              ...fixture.intern,
                              id: '7db6a753-9cb4-4da1-94fd-05aedc947893',
                              status: 'closed',
                            },
                          ],
                        },
                        key,
                      ).records
                    : []
                  : [
                      request.responseShape === 'didi-moka-detail'
                        ? // 合成详情提供国内地点；真实空地点仍由既有区域策略跳过，不猜测城市。
                          { ...job, locations: ['北京市'], description: '合成测试职责与要求' }
                        : job,
                    ],
              },
            ],
          });
        },
      });
      if (key === 'didi.intern') {
        blocked = true;
        await expect(run()).resolves.toMatchObject({
          status: 'partial',
          coverage: 'partial',
          errorCategory: 'access_blocked',
          stats: { created: 0, isolated: 0, staled: 0, closed: 0 },
        });
        expect(scopes).toHaveLength(2);
        expect(scopes[0]).toBe(scopes[1]);
        expect(scopes[0]?.disposed).toBe(true);
        blocked = false;
        cancel = new AbortController();
        await expect(run(cancel.signal)).resolves.toMatchObject({
          status: 'cancelled',
          stats: { created: 0, staled: 0, closed: 0 },
        });
        expect(scopes.at(-1)?.disposed).toBe(true);
        cancel = undefined;
      }
      // required 详情失败必须隔离，不能产生岗位或延迟补充任务。
      if (key === 'didi.social' || key === 'didi.intern') {
        detailFailure = true;
        await expect(run()).resolves.toMatchObject({
          kind: 'completed',
          stats: { created: 0, isolated: 1, followupEnqueued: 0 },
        });
        expect(db.prepare('SELECT count(*) FROM jobs').pluck().get()).toBe(0);
        detailFailure = false;
      }
      await created();
      // 2、社招按实际空页结束，实习保留浏览器报告的部分覆盖，两者都保护旧职位。
      if (key === 'didi.intern') {
        expect(scopes[0]).not.toBe(scopes.at(-1));
        expect(scopes.every((scope) => scope?.disposed)).toBe(true);
      }
      partial = true;
      await protectedJob(job.id, key !== 'didi.social');
      if (key === 'didi.intern') {
        const row = db
          .prepare(
            `SELECT absence_reliable FROM ${scanTaskProjection} WHERE coverage='partial' ORDER BY rowid DESC LIMIT 1`,
          )
          .get();
        expect(row).toEqual({ absence_reliable: 0 });
      }
    },
  );

  it('按物理入口展示招聘类型，保留逻辑渠道和对应官网链接', async () => {
    const db = await database();
    seedSourceCatalog(db, firstPartySourceCatalog);
    const web = new SqliteWebSourceRepository(db, undefined, firstPartySourceCatalog);
    const entries = web.listChannels().flatMap((channel) => channel.sources);
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    for (const { source } of firstPartyPhysicalSourceCatalog) {
      expect(byId.get(source.id)?.recruitmentType, source.adapterKey).toBe(source.recruitmentType);
    }

    // 1、同一渠道的两个实习入口分属不同官网。混合来源查询同样保留其物理类型。
    for (const [key, type] of [
      ['hypergryph.intern', 'campus'],
      ['hypergryph.intern.social', 'social'],
      ['didi.intern', 'mixed'],
    ] as const) {
      const item = entries.find((entry) => entry.adapterKey === key);
      if (!item) throw new Error(`缺少测试来源 ${key}`);
      expect(web.get(parseId(item.id, 'JobSource'))).toMatchObject({
        recruitmentType: type,
        recruitmentChannels: ['internship'],
      });
    }

    // 2、华为校招与实习共用页面路径，只有实习入口指定 INTERN 查询参数。
    const huawei = 'https://career.huawei.com/cn/campus-recruitment-job-list';
    expect(entries.find((entry) => entry.adapterKey === 'huawei.campus')?.officialUrl).toBe(huawei);
    expect(entries.find((entry) => entry.adapterKey === 'huawei.intern')?.officialUrl).toBe(
      huawei + '?recruitmentType=INTERN',
    );
  });

  it('重置滴滴旧精英校招的覆盖角色，保留原身份、停用状态与正常的逻辑渠道', async () => {
    const db = await database();
    const didi = firstPartySourceCatalog.filter(({ company }) => company.slug === 'didi');
    seedSourceCatalog(db, didi, { now: 1 });
    db.exec("UPDATE job_sources SET coverage_role='required' WHERE slug='didi-campus-elite'");
    seedSourceCatalog(db, didi, { now: 2 });
    const webChannels = new SqliteWebSourceRepository(db, undefined, didi).listChannels();
    expect(
      db
        .prepare(
          "SELECT id, coverage_role, enabled FROM job_sources WHERE slug = 'didi-campus-elite'",
        )
        .get(),
    ).toEqual({
      id: '018f0000-0000-7000-8000-000000000257',
      coverage_role: 'supplemental',
      enabled: 0,
    });
    expect(
      Object.fromEntries(
        webChannels
          .filter((channel) => channel.companyId === '018f0000-0000-7000-8000-000000000118')
          .map((channel) => [channel.channel, channel.supportStatus]),
      ),
    ).toEqual({ intern: 'supported', campus: 'supported', social: 'supported' });
  });
  it('runs the supported Tencent adapter through the real sync pipeline', async () => {
    const first = tencentListResponseSchema.parse(await readSample('tencent/list-page-1.json')).Data
      .Posts[0];
    if (!first) throw new Error('缺少腾讯职位样本');
    const detail = await readSample('tencent/detail.json');
    const { db, run } = await syncCase('tencent.social', {
      reply: ({ url }) =>
        new URL(url).pathname.endsWith('/Query')
          ? { Code: 200, Data: { Count: 1, Posts: [first] } }
          : detail,
    });
    await expect(run()).resolves.toMatchObject({
      kind: 'completed',
      status: 'succeeded',
      coverage: 'complete',
      stats: { discovered: 1, created: 1, followupEnqueued: 1 },
    });
    expect(db.prepare('SELECT title, status FROM jobs').get()).toEqual({
      title: first.RecruitPostName,
      status: 'active',
    });
  });

  it('keeps identity and missing state isolated between sibling physical sources', async () => {
    const db = await database();

    const channel = firstPartySourceCatalog.find(
      ({ channel }) => channel.slug === 'netease-campus',
    );
    if (!channel) throw new Error('缺少网易校招分区');
    seedSourceCatalog(db, [channel], { now: 1 });
    const sourceIds = channel.sources
      .slice(0, 2)
      .map((s) => s.id)
      .sort();
    for (const id of sourceIds) insertExistingJob(db, channel.company.id, id, 'same-official-id');
    db.prepare('UPDATE jobs SET missing_count = 1 WHERE source_id = ?').run(sourceIds[0]);
    expect(
      db.prepare('SELECT source_id, missing_count FROM jobs ORDER BY source_id').all(),
    ).toEqual([
      { source_id: sourceIds[0], missing_count: 1 },
      { source_id: sourceIds[1], missing_count: 0 },
    ]);
  });

  it('blocks legacy JCET campus sync without deleting jobs or scan history', async () => {
    const db = await database();

    const { catalog, registry } = createFirstPartySourceComposition([semiconductorIndustryPackage]);
    const jcet = catalog.filter((record) => record.company.slug === 'jcet');
    const campus = jcet.find((record) => record.channel.type === 'campus');
    const campusSource = campus?.sources[0];
    const socialSource = jcet.find((record) => record.channel.type === 'social')?.sources[0];
    if (!campus || !campusSource || !socialSource) throw new Error('Missing JCET catalog entries');
    const campusId = parseId(campusSource.id, 'JobSource');
    const socialId = parseId(socialSource.id, 'JobSource');
    const campusChannelId = parseId(campus.channel.id, 'SourceChannel');

    // 1、模拟仍保有启用位、职位和扫描记录的旧目录。
    seedSourceCatalog(
      db,
      jcet.map((record) =>
        record === campus
          ? {
              ...record,
              channel: { ...record.channel, enabledByDefault: true },
              sources: [{ ...campusSource, enabledByDefault: true, supportStatus: 'supported' }],
            }
          : record,
      ),
      { now: 1 },
    );
    const ids = new SystemIdGenerator();

    insertExistingJob(db, campus.company.id, campusId, 'legacy-campus-id');
    db.prepare(
      `INSERT INTO tasks(id,task_type,private_state,public_state,status,idempotency_key,available_at,created_at,started_at,finished_at)
       VALUES(?,'source.sync',?,?,'succeeded','legacy-campus-scan',1,1,1,1)`,
    ).run(
      ids.generate(),
      JSON.stringify({ sourceId: campusId, trigger: 'manual' }),
      JSON.stringify({
        scans: { [campusId]: { status: 'succeeded', coverage: 'complete', stats: {} } },
      }),
    );

    // 2、重新加载目录，旧启用位和历史不变，但同步按新的支持状态判定。
    assertSourceCatalogAvailable(db, jcet);
    seedSourceCatalog(db, jcet, { now: 2 });
    const management = new SqliteSourceManagementRepository(db);
    const web = new SqliteWebSourceRepository(db, undefined, jcet);
    for (const repository of [management, web]) {
      expect(repository.get(campusId)).toMatchObject({
        supportStatus: 'blocked',
        effectiveEnabled: false,
      });
      expect(repository.getChannel(campusChannelId)).toMatchObject({
        supportStatus: 'blocked',
        effectiveEnabled: false,
      });
      expect(repository.get(socialId)).toMatchObject({
        supportStatus: 'supported',
        effectiveEnabled: true,
      });
    }
    expect(db.prepare('SELECT enabled FROM job_sources WHERE id = ?').pluck().get(campusId)).toBe(
      1,
    );
    expect(
      db.prepare('SELECT enabled FROM source_channels WHERE id = ?').pluck().get(campusChannelId),
    ).toBe(1);
    expect(db.prepare('SELECT source_id, external_job_id, status FROM jobs').all()).toEqual([
      { source_id: campusId, external_job_id: 'legacy-campus-id', status: 'active' },
    ]);
    expect(db.prepare(`SELECT source_id, status FROM ${scanTaskProjection}`).all()).toEqual([
      { source_id: campusId, status: 'succeeded' },
    ]);

    const upsert = vi.fn();
    new SourceScheduleReconciliationService({
      sources: management,
      schedules: { upsert },
      jobIntakePolicy: { isReady: () => true, accepts: () => true, allowedJobFamilies: () => [] },
      activeChannel: () => 'campus',
      automation: () => ({ enabled: true, frequency: 'daily', time: '09:00' }),
    }).reconcile();
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ id: campusId, enabled: false }));

    const request = vi.fn();
    const service = new JobSyncService({
      uow: new SqliteUnitOfWork(db),
      registry,
      http: { request },
      clock,
      ids,
      options: { normalizerVersion: 'normalize-v1' },
    });
    await expect(
      service.run({ sourceId: campusId, trigger: 'manual' }, new AbortController().signal),
    ).rejects.toThrow('Source is not enabled.');
    expect(request).not.toHaveBeenCalled();
  });

  it('runs Meituan with a reference total mismatch without degrading the source', async () => {
    const list = (await readSample('meituan/list-page-1.json')) as { data: { list: unknown[] } };
    const detail = await readSample('meituan/detail.json');
    const job = list.data.list[0];
    if (!job) throw new Error('缺少美团职位样本');
    let total = 1;
    const { db, sourceId, run } = await syncCase('meituan.social', {
      reply: ({ url, body }) => {
        if (url.endsWith('/getJobDetail')) return detail;
        if (!url.endsWith('/getJobList')) throw new Error('意外请求 ' + url);
        const { page } = JSON.parse(body ?? '{}') as { page: { pageNo: number; pageSize: number } };
        return {
          data: {
            list: page.pageNo === 1 ? [job] : [],
            page: { ...page, totalPage: total, totalCount: total },
          },
          status: 1,
          message: '成功',
        };
      },
    });
    await expect(run()).resolves.toMatchObject({
      ...succeeded,
      stats: { discovered: 1, created: 1 },
    });
    total = 2;
    await expect(run()).resolves.toMatchObject({
      ...succeeded,
      stats: { discovered: 1, unchanged: 1 },
    });
    expect(db.prepare("SELECT count(*) FROM jobs WHERE status = 'active'").pluck().get()).toBe(1);
    expect(
      db
        .prepare('SELECT health_status, consecutive_failures FROM job_sources WHERE id = ?')
        .get(sourceId),
    ).toEqual({
      health_status: 'healthy',
      consecutive_failures: 0,
    });
  });
});
