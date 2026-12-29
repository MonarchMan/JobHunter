import { webFixture } from './fixtures/web.js';
import { seedProfile } from './fixtures/database.js';
import { assertExamples } from '../../../scripts/test/examples.js';
import { makeCandidateProfile } from '@jobhunter/user/testing';
import { describe, expect, it, vi } from 'vitest';
import { SqliteWebSourceRepository } from '@jobhunter/recruitment/persistence/web-source-repository';
import { nextPageHref, parseWebJobQuery } from '../src/server/job-query.js';
import { seedPlatformJobs } from './fixtures/platform-jobs.js';
import type { WebApplicationServices } from '../src/server/container.js';
import {
  SqliteCompanyLookupRepository,
  SqliteJobQueryRepository,
} from '@jobhunter/recruitment/persistence/job-query-repository';
import { SqliteJobScoreReader } from '@jobhunter/matching/persistence/job-score-reader';
import { parseId } from '@jobhunter/common/domain';
/** 同名平台来源、官网三种状态和版本化评分共同覆盖查询与游标。 */
async function jobFixture(): Promise<
  Awaited<ReturnType<typeof webFixture>> & { services: WebApplicationServices }
> {
  const database = await webFixture();
  seedPlatformJobs(database);
  // 同名平台公司先于官网写入，确保查询不依赖全库 LIMIT 1 的偶然顺序。
  database.client
    .prepare(
      "UPDATE companies SET name='腾讯' WHERE id IN (SELECT company_id FROM company_external_identities)",
    )
    .run();
  const { services } = database.open();
  const insert = database.client.prepare(
    `INSERT INTO jobs
       (id, company_id, source_id, external_job_id, title, department, job_family,
        recruitment_category, locations_json, description, detail_url, apply_url, status, missing_count,
        content_hash, first_seen_at, last_seen_at, created_at, updated_at)
       VALUES (?, '018f0000-0000-7000-8000-000000000101',
        '018f0000-0000-7000-8000-000000000201', ?, ?, '大模型平台', '研发', 'internship', ?, ?, ?, ?,
        ?, 0, ?, 1, 1, 1, ?)`,
  );
  for (const [index, title, location, description, status] of [
    [1, 'Agent 开发工程师', '北京', '建设 Agent 平台', 'active'],
    [2, '大模型应用工程师', '深圳', '开发大模型应用', 'stale'],
    [3, '历史算法工程师', '上海', '职位已关闭', 'closed'],
  ] as const) {
    insert.run(
      '018f0000-0000-7000-8000-00000000040' + String(index),
      'web-job-' + String(index),
      title,
      JSON.stringify([location]),
      description,
      'https://careers.tencent.com/job/' + String(index),
      'https://careers.tencent.com/apply/' + String(index),
      status,
      'hash-' + String(index),
      4 - index,
    );
  }
  database.client
    .prepare(
      `WITH scan_input (id, source_id, trigger, status, coverage, stats_json, started_at, finished_at) AS (VALUES ('018f0000-0000-7000-8000-000000000501', '018f0000-0000-7000-8000-000000000201', 'manual', 'succeeded', 'complete', '{}', 1, 2))
INSERT INTO tasks(id,task_type,private_state,public_state,status,idempotency_key,attempt_count,available_at,created_at,started_at,finished_at)
 SELECT id,'source.sync',json_object('sourceId',source_id,'trigger',trigger),json_object('scans',json_object(source_id,json_object('status',status,'coverage',coverage,'stats',json(stats_json)))),CASE WHEN status='partial' THEN 'succeeded' ELSE status END,'fixture:'||id,1,started_at,started_at,started_at,finished_at FROM scan_input`,
    )
    .run();
  database.client
    .prepare(
      `UPDATE jobs SET content_id='018f0000-0000-7000-8000-000000000503',content_hash='revision-hash',source_payload_hash=?,source_url='https://careers.tencent.com/job/1'  WHERE jobs.id='018f0000-0000-7000-8000-000000000401'`,
    )
    .run('d'.repeat(64));
  seedProfile(database.client, makeCandidateProfile({ targetRoles: ['研发'] }));
  database.client.exec(`
 INSERT INTO job_metadata(id,job_id,name,value,created_at,updated_at)
 VALUES('018f0000-0000-7000-8000-000000000604','018f0000-0000-7000-8000-000000000401','match_result',
 '{"content_id":"018f0000-0000-7000-8000-000000000503","profile_version_id":"018f0000-0000-7000-8000-000000000602",
 "enrichment_id":null,"rules_hash":"fixture","filter_status":"eligible","total_score":78,"input_hash":"match-hash",
 "components":[{"dimension":"skills","score":28,"max_score":35}],"risk_results":[],"unknown_rules":[],"model":null}',3,3)`);
  return { ...database, services };
}
describe('Web job listing', () => {
  it('keeps task job scopes exact across pagination and changed content revisions', async () => {
    const root = await jobFixture();

    const batch = '018f0000-0000-7000-8000-000000000990';
    const jobIds = ['018f0000-0000-7000-8000-000000000401', '018f0000-0000-7000-8000-000000000403'];
    const revisions = [
      '018f0000-0000-7000-8000-000000000991',
      '018f0000-0000-7000-8000-000000000992',
    ];
    const profile = '018f0000-0000-7000-8000-000000000602';
    const profileTask = '018f0000-0000-7000-8000-000000000993';
    const profileId = '018f0000-0000-7000-8000-000000000601';
    root.client
      .prepare(
        `INSERT INTO tasks (id,task_type,private_state,status,idempotency_key,available_at,created_at) VALUES (?,'resume.profile.extract',?,'failed',?,0,0)`,
      )
      .run(profileTask, JSON.stringify({ profileId }), profileTask);
    const platformTask = root.client
      .prepare("SELECT id FROM tasks WHERE task_type='platform.boss'")
      .pluck()
      .get() as string;
    root.client
      .prepare(
        `INSERT INTO tasks (id,task_type,private_state,status,idempotency_key,available_at,created_at) VALUES (?,'match.score-batch',?,'succeeded',?,0,0)`,
      )
      .run(
        batch,
        JSON.stringify({
          jobIds,
          jobRevisionIds: revisions,
          profileVersionId: profile,
          mode: 'rules',
        }),
        batch,
      );

    expect(root.services.diagnostics.getTask(profileTask)?.navigation?.profileId).toBe(profileId);
    const scope = {
      taskId: batch,
      source: 'official',
      category: 'all',
      status: 'active,stale,closed',
      limit: '1',
    };
    const first = root.services.webJobs.list(parseWebJobQuery(scope));
    const second = root.services.webJobs.list(parseWebJobQuery({ ...scope, page: '2' }));
    expect(first.page.total).toBe(2);
    expect([...first.items, ...second.items].map((job) => job.id).sort()).toEqual(
      [...jobIds].sort(),
    );
    expect(root.services.diagnostics.getTask(batch)?.navigation).toMatchObject({
      profileVersionId: profile,
      jobScopes: [{ sourceKind: 'official', count: 2 }],
    });
    const platform = root.services.webJobs.list(
      parseWebJobQuery({ source: 'platform', category: 'all', taskId: platformTask }),
    );
    expect(platform.page.total).toBe(2);
    expect(platform.items.every((job) => job.title.startsWith('BOSS'))).toBe(true);
    expect(
      root.services.webJobs.list(
        parseWebJobQuery({ source: 'platform', category: 'all', taskId: batch }),
      ).page.total,
    ).toBe(0);
  });
  assertExamples(['updated_desc', 'published_desc', 'score_desc'] as const)(
    'keeps %s globally correct without materializing all profile scores',
    async (sort) => {
      const root = await jobFixture();

      const profile = parseId('018f0000-0000-7000-8000-000000000602', 'ProfileVersion');
      const jobId = (suffix: number): string =>
        `018f0000-0000-7000-8000-${String(suffix).padStart(12, '0')}`;
      // 1、最高分刻意放在时间顺序的后页，零分、旧内容和未评分分别覆盖。
      const insertJob = root.client.prepare(`
            INSERT INTO jobs (id, company_id, source_id, external_job_id, title,
              recruitment_category, locations_json, description, detail_url, apply_url,
              status, missing_count, content_hash, content_id, first_seen_at, last_seen_at,
              created_at, updated_at, published_at)
            SELECT ?, company_id, source_id, ?, '分页评分样本', recruitment_category,
              locations_json, description, detail_url, apply_url, 'active', 0, ?, ?, 1, 1, 1, ?, ?
            FROM jobs WHERE id = ?`);
      for (const suffix of [404, 405]) {
        insertJob.run(
          jobId(suffix),
          `score-${String(suffix)}`,
          `hash-${String(suffix)}`,
          jobId(suffix + 100),
          suffix - 400,
          suffix,
          jobId(401),
        );
      }
      root.client
        .prepare('UPDATE jobs SET content_id = ?, published_at = 200 WHERE id = ?')
        .run(jobId(502), jobId(402));
      root.client.prepare('UPDATE jobs SET published_at = 100 WHERE id = ?').run(jobId(401));
      const insertScore = root.client.prepare(`INSERT INTO job_metadata
            (id, job_id, name, value, created_at, updated_at) VALUES (?, ?, 'match_result', ?, 1, 1)`);
      for (const [job, content, score] of [
        [402, 502, 95],
        [404, 504, 0],
        [405, 999, 100],
        [403, 503, 60],
      ] as const) {
        insertScore.run(
          jobId(job + 1000),
          jobId(job),
          JSON.stringify({
            content_id: jobId(content),
            profile_version_id: profile,
            total_score: score,
          }),
        );
      }
      const reader = new SqliteJobScoreReader(root.client);
      const scores = vi.spyOn(reader, 'scores');

      const repository = new SqliteJobQueryRepository(root.client, reader);
      expect(() => repository.query({ minimumScore: 80 })).toThrow(/require profileVersionId/);
      const expected =
        sort === 'updated_desc'
          ? [405, 404, 401, 402]
          : sort === 'published_desc'
            ? [405, 404, 402, 401]
            : [402, 401, 404, 405];
      const expectedScores: Record<number, number | null> = { 401: 78, 402: 95, 404: 0, 405: null };
      const filter = {
        sourceKind: 'official' as const,
        statuses: ['active', 'stale'] as const,
        profileVersionId: profile,
        sort,
        pageSize: 1,
      };
      // 时间排序仅批量读取当页的评分，评分排序在数据库全局排序后截页。
      let cursor: string | undefined;
      for (const [index, suffix] of expected.entries()) {
        scores.mockClear();
        const page = repository.query({ ...filter, page: index + 1 });
        expect(page.items).toMatchObject([{ id: jobId(suffix), score: expectedScores[suffix] }]);
        if (sort === 'score_desc') expect(scores).not.toHaveBeenCalled();
        else
          expect(scores).toHaveBeenCalledExactlyOnceWith(profile, [
            jobId(suffix === 401 ? 503 : suffix + 100),
          ]);
        const next = repository.query({ ...filter, ...(cursor ? { cursor } : {}) });
        expect(next.items).toEqual(page.items);
        cursor = next.nextCursor ?? undefined;
      }
      expect(cursor).toBeUndefined();
      // 3、所有排序的最低分必须在分页前生效，搜索物化路径与普通路径一致。
      for (const search of [undefined, '']) {
        scores.mockClear();
        const page = repository.query({
          ...filter,
          page: 20,
          minimumScore: 80,
          ...(search === undefined ? {} : { search: '工程师' }),
        });
        expect(page.total).toBe(1);
        expect(page.page).toBe(1);
        expect(page.items[0]).toMatchObject({ id: jobId(402), score: 95 });
        expect(scores).not.toHaveBeenCalled();
      }
      expect(repository.query({ ...filter, page: 1, minimumScore: 0 }).total).toBe(3);
      expect(repository.query({ ...filter, page: 1, minimumScore: 100 }).items).toEqual([]);
      // 4、详情只请求所选职位的当前内容。无画像不查分，零分与无分数保持区分。
      scores.mockClear();
      expect(repository.get(parseId(jobId(401), 'Job'))?.score).toBeNull();
      expect(scores).not.toHaveBeenCalled();
      expect(repository.get(parseId(jobId(401), 'Job'), profile)?.score).toBe(78);
      expect(scores).toHaveBeenCalledExactlyOnceWith(profile, [jobId(503)]);
      expect(repository.get(parseId(jobId(404), 'Job'), profile)?.score).toBe(0);
      expect(repository.get(parseId(jobId(405), 'Job'), profile)?.score).toBeNull();
      const otherProfile = parseId(jobId(998), 'ProfileVersion');
      expect(
        repository.query({ ...filter, page: 1, profileVersionId: otherProfile }).items[0]?.score,
      ).toBeNull();
      if (sort !== 'score_desc') return;
      // 5、同分必须按职位 ID 稳定排列，跨页游标不能重复或漏项。
      root.client
        .prepare(
          "UPDATE job_metadata SET value = json_set(value, '$.total_score', 78) WHERE job_id = ? AND name = 'match_result'",
        )
        .run(jobId(402));
      const tied = repository.query({ ...filter, sort: 'score_desc', page: 1 });
      expect(tied.items[0]?.id).toBe(jobId(401));
      expect(
        repository.query({ ...filter, sort: 'score_desc', cursor: tied.nextCursor ?? '' }).items[0]
          ?.id,
      ).toBe(jobId(402));
    },
  );
  it('returns and sorts source dates independently of local content and observation times', async () => {
    const root = await jobFixture();

    // 1、来源日期决定 published_desc 顺序，不能受本地写入时间影响。
    root.client.exec(
      "UPDATE jobs SET published_at=CASE external_job_id WHEN 'web-job-1' THEN 100 ELSE 200 END WHERE external_job_id LIKE 'web-job-%'",
    );
    const query = parseWebJobQuery({});
    expect(query.sort).toBe('published_desc');
    expect(root.services.settings.get().jobListPreferences.defaultSort).toBe('published_desc');
    expect(root.services.webJobs.list(query).items.slice(0, 1)).toMatchObject([
      {
        title: '大模型应用工程师',
        publishedAt: new Date(200).toISOString(),
        updatedAt: new Date(2).toISOString(),
      },
    ]);
    // 1.a、显式排序仍优先，不能被默认发布时间顺序覆盖。
    expect(
      root.services.webJobs.list(parseWebJobQuery({ sort: 'updated_desc' })).items[0]?.title,
    ).toBe('Agent 开发工程师');
    root.client.exec(
      "UPDATE jobs SET published_at=CASE external_job_id WHEN 'web-job-2' THEN 0 ELSE NULL END",
    );
    const firstPage = root.services.webJobs.list(parseWebJobQuery({ limit: '1' }));
    expect(firstPage.items[0]).toMatchObject({
      title: '大模型应用工程师',
      publishedAt: new Date(0).toISOString(),
    });
    expect(
      root.services.webJobs.list(parseWebJobQuery({ limit: '1', page: '2' })).items[0],
    ).toMatchObject({ title: 'Agent 开发工程师', publishedAt: null });
  });
  it('keeps filters in URLs and uses stable forward cursors with closed hidden by default', async () => {
    const root = await jobFixture();

    const query = parseWebJobQuery({ company: '腾讯', limit: '1' });
    const first = root.services.webJobs.list(query);
    expect(first.items).toHaveLength(1);
    expect(first.items[0]).toMatchObject({
      title: 'Agent 开发工程师',
      status: 'active',
      updatedAt: new Date(3).toISOString(),
    });
    expect(first.nextCursor).toBeTruthy();
    const href = nextPageHref({ company: '腾讯', limit: '1' }, first.nextCursor ?? '');
    expect(href).toContain('company=%E8%85%BE%E8%AE%AF');
    const secondQuery = parseWebJobQuery(
      Object.fromEntries(new URL(`http://localhost${href}`).searchParams.entries()),
    );
    const second = root.services.webJobs.list(secondQuery);
    expect(second.items).toMatchObject([{ status: 'stale', locations: ['深圳'] }]);
    expect([...first.items, ...second.items]).not.toContainEqual(
      expect.objectContaining({ status: 'closed' }),
    );
    const closed = root.services.webJobs.list(parseWebJobQuery({ status: 'closed' }));
    expect(closed.items).toMatchObject([{ title: '历史算法工程师', status: 'closed' }]);
    const located = root.services.webJobs.list(parseWebJobQuery({ location: '北京' }));
    expect(located.items.map((item) => item.title)).toEqual(['Agent 开发工程师']);
    // 1、未知招聘类别的平台职位默认可见，官网默认视图不混入平台。
    const platform = (
      filters: Record<string, string> = {},
    ): ReturnType<typeof root.services.webJobs.list> =>
      root.services.webJobs.list(
        parseWebJobQuery({ source: 'platform', company: '腾讯', ...filters }),
      );
    expect(platform().page.total).toBe(3);
    expect(
      platform().items.every((job) => job.publishedAt === null && job.recruitmentCategory === null),
    ).toBe(true);
    const boss = { provider: 'boss', q: '平台工程师', limit: '1' };
    expect(platform(boss).page.total).toBe(2);
    expect(platform({ ...boss, page: '2' }).items[0]?.id).not.toBe(platform(boss).items[0]?.id);
    expect(platform({ provider: 'zhilian' }).page.total).toBe(1);
    expect(platform({ category: 'internship' }).page.total).toBe(0);
    const detail = root.services.webJobDetails.get(
      '018f0000-0000-7000-8000-000000000401',
      '018f0000-0000-7000-8000-000000000602',
    );
    expect(detail).toMatchObject({
      detailUrl: 'https://careers.tencent.com/job/1',
      applyUrl: 'https://careers.tencent.com/apply/1',
      revisions: [{ revisionNumber: 1, changes: {} }],
      matches: [
        {
          totalScore: 78,
          components: [{ dimension: 'skills', score: 28, maximumScore: 35, matchedEvidence: [] }],
          ruleOutcomes: [],
          advice: { status: 'not_requested' },
        },
      ],
    });
  });
  it('rejects malformed score and status filters at the HTTP boundary parser', () => {
    expect(() => parseWebJobQuery({ minScore: 'NaN' })).toThrow();
    expect(() => parseWebJobQuery({ status: 'unknown' })).toThrow();
    expect(() => parseWebJobQuery({ source: 'invalid' })).toThrow();
    expect(() => parseWebJobQuery({ source: 'platform', provider: 'invalid' })).toThrow();
  });
  it('按类别搜索时正确转义通配符、收敛页码并保留发布时间索引', async () => {
    const root = await jobFixture();
    const repository = new SqliteJobQueryRepository(
      root.client,
      new SqliteJobScoreReader(root.client),
    );
    const filter = { sourceKind: 'official', page: 99, pageSize: 1 } as const;
    expect(repository.query({ ...filter, search: '工程师' })).toMatchObject({ total: 3, page: 3 });
    for (const search of ['%', '_', '!'])
      expect(repository.query({ ...filter, search })).toMatchObject({ total: 0, page: 1 });
    root.client.exec(
      "UPDATE jobs SET recruitment_category='social',department='平台 50%_!' WHERE status='closed'",
    );
    expect(
      repository.query({ ...filter, recruitmentCategory: 'social', search: '50%_!' }),
    ).toMatchObject({ total: 1, items: [{ title: '历史算法工程师' }] });
    expect(
      repository.query({
        ...filter,
        statuses: ['active'],
        locations: ['北京'],
        jobFamilies: ['研发'],
        search: 'Agent',
      }).items,
    ).toMatchObject([{ title: 'Agent 开发工程师' }]);
    expect(new SqliteCompanyLookupRepository(root.client).findBySelector('tencent')).toMatchObject({
      id: '018f0000-0000-7000-8000-000000000101',
    });
    const plan = root.client
      .prepare(
        "EXPLAIN QUERY PLAN SELECT id FROM jobs WHERE recruitment_category='internship' ORDER BY COALESCE(published_at,-1) DESC,id ASC LIMIT 20",
      )
      .all();
    expect(JSON.stringify(plan)).toContain('jobs_category_published_page_idx');
    expect(JSON.stringify(plan)).not.toContain('TEMP B-TREE');
  });
  it('loads unique official company choices without reading task history, including disabled sources', async () => {
    const root = await jobFixture();

    const expected = root.services.webSources.companyNames();
    root.client.exec("UPDATE job_sources SET enabled=0 WHERE source_kind='official'");
    // 1、平台公司设置独有名字，不能混入官网选项；停用不删除官网公司。
    root.client.exec(
      "UPDATE companies SET name='仅平台公司' WHERE id IN (SELECT company_id FROM company_external_identities)",
    );
    expect(root.services.webSources.companyNames()).toEqual(expected);
    expect(root.services.webSources.companyNames()).not.toContain('仅平台公司');
    expect(new Set(root.services.webSources.companyNames()).size).toBe(expected.length);
    const prepare = vi.spyOn(root.client, 'prepare');
    expect(new SqliteWebSourceRepository(root.client).companyNames()).toContain('腾讯');
    expect(prepare).toHaveBeenCalledOnce();
    expect(String(prepare.mock.calls[0]?.[0])).not.toMatch(
      /tasks|application_settings|public_state/,
    );
    prepare.mockRestore();
  });
  it('filters official jobs and company choices by enabled industry without hiding platform jobs', async () => {
    const root = await jobFixture();

    const officialBefore = root.services.webJobs.list(parseWebJobQuery({}));
    const platformBefore = root.services.webJobs.list(parseWebJobQuery({ source: 'platform' }));
    const storedJobs = root.client.prepare('SELECT count(*) FROM jobs').pluck().get();
    expect(officialBefore.page.total).toBeGreaterThan(0);
    expect(platformBefore.page.total).toBeGreaterThan(0);
    // 1、停用全部行业只影响官网列表投影，不删除职位，也不影响平台列表。
    for (const extension of root.services.extensions.list())
      if (extension.kind === 'industry') root.services.extensions.set(extension.id, false);
    expect(root.services.webSources.companyNames()).toEqual([]);
    expect(root.services.webJobs.list(parseWebJobQuery({})).page.total).toBe(0);
    expect(root.services.webJobs.list(parseWebJobQuery({ source: 'platform' })).page.total).toBe(
      platformBefore.page.total,
    );
    expect(root.client.prepare('SELECT count(*) FROM jobs').pluck().get()).toBe(storedJobs);
    // 2、恢复任一所属行业后，公司选项、官网职位和多公司并集查询一并恢复。
    root.services.extensions.set('industry.internet-technology', true);
    expect(root.services.webSources.companyNames()).toContain('腾讯');
    const restored = root.services.webJobs.list(parseWebJobQuery({ company: '腾讯,不存在的公司' }));
    expect(restored.page.total).toBe(officialBefore.page.total);
    expect(restored.items.every((job) => job.companyName === '腾讯')).toBe(true);
  });
});
