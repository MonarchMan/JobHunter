import { SqliteJobScoreReader } from '@jobhunter/matching/persistence/job-score-reader';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { decideJobMerge, type NormalizedJob } from '@jobhunter/recruitment/domain';
import { parseId, parseContentHash, utcInstant } from '@jobhunter/common/domain';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { makeNormalizedJob } from '@jobhunter/recruitment/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  openSqliteDatabase,
  type SqliteDatabaseHandle,
} from '@jobhunter/common/persistence/connection';
import { PersistenceError } from '@jobhunter/common/persistence/errors';
import { SqliteArtifactStore } from '@jobhunter/user/persistence/artifact-store';
import {
  SqliteCompanyLookupRepository,
  SqliteJobQueryRepository,
} from '@jobhunter/recruitment/persistence/job-query-repository';
import { SqliteSettingsStore } from '@jobhunter/recruitment/persistence/settings';
import { SqliteUnitOfWork } from '@jobhunter/recruitment/persistence/unit-of-work';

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
async function setup(): Promise<SqliteDatabaseHandle> {
  const root = await createTemporaryDataRoot('jobhunter-repository-');
  const handle = openSqliteDatabase({ dataRoot: root.path });
  resources.push({ root, handle });
  return handle;
}

/** 构造测试输入或执行断言的辅助逻辑。 */
function seedSync(handle: SqliteDatabaseHandle): void {
  handle.client.exec(`
    INSERT INTO companies
      (id, slug, name, aliases_json, enabled, created_at, updated_at)
    VALUES
      ('018f0000-0000-7000-8000-000000000001', 'fixture', 'Fixture', '[]', 1, 1, 1);
    INSERT INTO source_channels
      (id, company_id, channel, slug, enabled, created_at, updated_at)
    VALUES
      ('018f0000-0000-7000-8200-000000000103',
       '018f0000-0000-7000-8000-000000000001', 'social', 'fixture-social', 1, 1, 1);
    INSERT INTO job_sources
      (id, company_id, channel_id, slug, adapter_key, base_url, config_json,
       sync_policy_version, sync_policy_json, enabled, support_status, health_status,
       created_at, updated_at)
    VALUES
      ('018f0000-0000-7000-8000-000000000002',
       '018f0000-0000-7000-8000-000000000001',
       '018f0000-0000-7000-8200-000000000103', 'fixture', 'fixture',
       'https://example.com', '{}', '1', '{}', 1, 'supported', 'healthy', 1, 1);
    WITH scan_input (id, source_id, trigger, status, coverage, stats_json, started_at) AS (VALUES ('018f0000-0000-7000-8000-000000000010', '018f0000-0000-7000-8000-000000000002', 'manual', 'running', 'unknown', '{}', 1))
INSERT INTO tasks(id,task_type,private_state,public_state,status,idempotency_key,attempt_count,available_at,created_at,started_at,finished_at,error_category,error_summary) SELECT id,'source.scan',json_object('sourceId',source_id,'trigger',trigger),json_object('status',status,'coverage',coverage,'stats',json(scan_input.stats_json),'coverageEvidence',json('{}')),CASE WHEN status='partial' THEN 'succeeded' ELSE status END,'source.scan:'||id,1,started_at,started_at,started_at,NULL,NULL,NULL FROM scan_input;
  `);
}

describe('SqliteUnitOfWork and job repository', () => {
  it('atomically persists a job, revision, observation and first status event', async () => {
    const handle = await setup();
    seedSync(handle);
    const normalized = makeNormalizedJob();
    const decision = createDecision(normalized);
    const uow = new SqliteUnitOfWork(handle.client);
    uow.run(({ jobs }) => {
      jobs.persistMutation({
        decision,
        jobId: parseId('018f0000-0000-7000-8000-000000000003', 'Job'),
        revisionId: '018f0000-0000-7000-8000-000000000004',
        statusEventId: '018f0000-0000-7000-8000-000000000005',
        sourcePayloadHash: parseContentHash('a'.repeat(64)),
        sourceUrl: 'https://example.com/job/1',
        normalizerVersion: '1',
        syncRunId: parseId('018f0000-0000-7000-8000-000000000010', 'SyncRun'),
        observedAt: utcInstant(1_700_000_000_000),
      });
    });

    for (const table of ['jobs', 'job_observations', 'events']) {
      expect(handle.client.prepare(`SELECT count(*) FROM ${table}`).pluck().get()).toBe(1);
    }
    const current = uow.run(({ jobs }) =>
      jobs.findCurrent({ sourceId: normalized.sourceId, externalJobId: normalized.externalJobId }),
    );
    expect(current?.normalized).toEqual(normalized);
    expect(current?.revisionNumber).toBe(1);
  });

  it('rolls back the current projection and status event when observation insertion fails', async () => {
    const handle = await setup();
    seedSync(handle);
    const normalized: NormalizedJob = makeNormalizedJob({ externalJobId: 'fixture-job-2' });
    handle.client.exec(
      "CREATE TEMP TRIGGER fixture_observation_failure BEFORE INSERT ON job_observations BEGIN SELECT RAISE(ABORT, 'synthetic observation failure'); END",
    );
    const uow = new SqliteUnitOfWork(handle.client);

    expect(() => {
      uow.run(({ jobs }) => {
        jobs.persistMutation({
          decision: createDecision(normalized),
          jobId: parseId('018f0000-0000-7000-8000-000000000020', 'Job'),
          revisionId: '018f0000-0000-7000-8000-000000000021',
          statusEventId: '018f0000-0000-7000-8000-000000000022',
          sourcePayloadHash: parseContentHash('a'.repeat(64)),
          sourceUrl: 'https://example.com/job/2',
          normalizerVersion: '1',
          syncRunId: parseId('018f0000-0000-7000-8000-000000000010', 'SyncRun'),
          observedAt: utcInstant(1_700_000_000_000),
        });
      });
    }).toThrow();
    expect(
      handle.client
        .prepare("SELECT count(*) FROM jobs WHERE external_job_id = 'fixture-job-2'")
        .pluck()
        .get(),
    ).toBe(0);
    expect(
      handle.client
        .prepare("SELECT count(*) FROM events WHERE id = '018f0000-0000-7000-8000-000000000022'")
        .pluck()
        .get(),
    ).toBe(0);
  });

  it('rejects asynchronous work before committing it', async () => {
    const handle = await setup();
    const uow = new SqliteUnitOfWork(handle.client);
    expect(() => uow.run(() => Promise.resolve())).toThrow(/must be synchronous/);
  });
});

describe('SqliteArtifactStore', () => {
  it('writes atomically under the data root and reuses duplicate content', async () => {
    const handle = await setup();
    const store = new SqliteArtifactStore(handle.client, handle.dataRoot);
    const content = new TextEncoder().encode('same content');
    const first = await store.put({
      id: '018f0000-0000-7000-8000-000000000030',
      kind: 'resume',
      mediaType: 'text/plain',
      content,
      createdAt: utcInstant(1),
    });
    const second = await store.put({
      id: '018f0000-0000-7000-8000-000000000031',
      kind: 'resume',
      mediaType: 'text/plain',
      content,
      createdAt: utcInstant(2),
    });
    expect(second.id).toBe(first.id);
    expect(await readFile(store.resolve(first.relativePath), 'utf8')).toBe('same content');
    expect(handle.client.prepare('SELECT count(*) FROM entities').pluck().get()).toBe(1);
    expect(handle.client.prepare('SELECT count(*) FROM files').pluck().get()).toBe(1);
  });

  it('rejects absolute and parent traversal paths', async () => {
    const handle = await setup();
    const store = new SqliteArtifactStore(handle.client, handle.dataRoot);
    expect(() => store.resolve('../outside')).toThrow(PersistenceError);
    expect(() => store.resolve(path.resolve('outside'))).toThrow(PersistenceError);
  });

  it('appends a new entity version to an existing logical file', async () => {
    const handle = await setup();
    const store = new SqliteArtifactStore(handle.client, handle.dataRoot);
    const duplicateId = '018f0000-0000-7000-8000-000000000032';
    await store.put({
      id: duplicateId,
      kind: 'resume',
      mediaType: 'text/plain',
      content: new TextEncoder().encode('registered content'),
      createdAt: utcInstant(1),
    });

    const orphanContent = new TextEncoder().encode('must be cleaned up');
    const second = await store.put({
      id: duplicateId,
      kind: 'resume',
      mediaType: 'text/plain',
      content: orphanContent,
      createdAt: utcInstant(2),
    });

    expect(second.id).toBe(duplicateId);
    expect(handle.client.prepare('SELECT count(*) FROM entities').pluck().get()).toBe(2);
    expect(handle.client.prepare('SELECT count(*) FROM file_entity_mappings').pluck().get()).toBe(
      2,
    );
  });

  it('reads and verifies an exact logical file version', async () => {
    const handle = await setup();
    const store = new SqliteArtifactStore(handle.client, handle.dataRoot);
    const fileId = '018f0000-0000-7000-8000-000000000033';
    await store.put({
      id: fileId,
      kind: 'interview_research',
      mediaType: 'text/markdown; charset=utf-8',
      content: new TextEncoder().encode('frozen prompt v1'),
      createdAt: utcInstant(1),
      logicalFile: 'new',
    });
    const second = await store.put({
      id: fileId,
      kind: 'interview_research',
      mediaType: 'text/markdown; charset=utf-8',
      content: new TextEncoder().encode('frozen prompt v2'),
      createdAt: utcInstant(2),
      logicalFile: 'reuse',
    });

    const firstContent = await store.read({
      id: fileId,
      versionNo: 1,
      kind: 'interview_research',
      maximumBytes: 1_024,
    });
    expect(new TextDecoder().decode(firstContent.content)).toBe('frozen prompt v1');
    await expect(
      store.read({ id: fileId, versionNo: 1, kind: 'resume', maximumBytes: 1_024 }),
    ).rejects.toThrow(/not found/u);
    await expect(
      store.read({
        id: fileId,
        versionNo: 2,
        kind: 'interview_research',
        maximumBytes: 4,
      }),
    ).rejects.toThrow(/size/u);

    await writeFile(store.resolve(second.relativePath), 'tampered content', 'utf8');
    await expect(
      store.read({
        id: fileId,
        versionNo: 2,
        kind: 'interview_research',
        maximumBytes: 1_024,
      }),
    ).rejects.toThrow(/stored metadata|content hash/u);
  });
});

describe('SqliteSettingsStore', () => {
  it('accepts only allowlisted, schema-valid, non-sensitive settings', async () => {
    const handle = await setup();
    const settings = new SqliteSettingsStore(handle.client);
    settings.set('ui.jobList', { pageSize: 50, sort: 'updated_desc' }, utcInstant(1));
    expect(settings.get('ui.jobList')).toEqual({ pageSize: 50, sort: 'updated_desc' });
    expect(() => {
      settings.set('model.apiKey', { value: 'secret' }, utcInstant(2));
    }).toThrow(/not allowlisted/);
    expect(() => {
      settings.set(
        'ui.jobList',
        { pageSize: 50, sort: 'updated_desc', apiKey: 'secret' },
        utcInstant(2),
      );
    }).toThrow();
  });
});

describe('SqliteJobQueryRepository', () => {
  it('combines escaped keyword search and structured filters with stable cursor pagination', async () => {
    const handle = await setup();
    seedSync(handle);
    const insert = handle.client.prepare(
      `INSERT INTO jobs
       (id, company_id, source_id, external_job_id, title, department, job_family,
        locations_json, description, detail_url, apply_url, status, missing_count,
        content_hash, first_seen_at, last_seen_at, created_at, updated_at)
       VALUES (?, '018f0000-0000-7000-8000-000000000001',
               '018f0000-0000-7000-8000-000000000002', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1, 1, 1, ?)`,
    );
    insert.run(
      '018f0000-0000-7000-8000-000000000040',
      'query-job-1',
      'Agent 开发工程师',
      '大模型平台',
      '研发',
      '["北京"]',
      '建设大模型 Agent 应用',
      'https://example.com/job/1',
      'https://example.com/apply/1',
      'active',
      'hash-1',
      10,
    );
    insert.run(
      '018f0000-0000-7000-8000-000000000041',
      'query-job-2',
      '推荐算法工程师',
      '推荐平台',
      '算法',
      '["上海"]',
      '负责推荐系统',
      'https://example.com/job/2',
      'https://example.com/apply/2',
      'closed',
      'hash-2',
      9,
    );

    const repository = new SqliteJobQueryRepository(
      handle.client,
      new SqliteJobScoreReader(handle.client),
    );
    const filtered = repository.query({
      search: '大模型',
      locations: ['北京'],
      statuses: ['active'],
      jobFamilies: ['研发'],
    });
    expect(filtered.items.map((job) => job.id)).toEqual(['018f0000-0000-7000-8000-000000000040']);

    const prepare = vi.spyOn(handle.client, 'prepare');
    const searched = repository.query({ search: '工程师', page: 1, pageSize: 1 });
    expect(prepare).toHaveBeenCalledTimes(1);
    prepare.mockRestore();
    expect(searched).toMatchObject({ total: 2, page: 1, pageSize: 1 });
    expect(searched.nextCursor).not.toBeNull();
    if (!searched.nextCursor) throw new Error('Expected a search cursor.');
    expect(
      repository.query({ search: '工程师', cursor: searched.nextCursor, limit: 1 }).items[0]?.id,
    ).toBe('018f0000-0000-7000-8000-000000000041');
    expect(repository.query({ search: '工程师', page: 1, sort: 'published_desc' }).items).toEqual(
      repository.query({ search: '工程师', sort: 'published_desc' }).items,
    );
    expect(repository.query({ search: '工程师', page: 99, pageSize: 1 })).toMatchObject({
      total: 2,
      page: 2,
      items: [{ id: '018f0000-0000-7000-8000-000000000041' }],
      nextCursor: null,
    });
    for (const search of ['不存在', '%', '_', '!']) {
      expect(repository.query({ search, page: 99, pageSize: 1 })).toEqual({
        total: 0,
        page: 1,
        pageSize: 1,
        items: [],
        nextCursor: null,
      });
    }
    expect(
      repository.query({
        search: '大模型',
        page: 1,
        statuses: ['active'],
        locations: ['北京'],
        jobFamilies: ['研发'],
      }).items,
    ).toEqual(filtered.items);

    // 两条职位标题都命中，分类搜索只能统计当前类别，部门中的通配符仍按原文匹配。
    handle.client.exec(`
      UPDATE jobs SET recruitment_category = CASE status WHEN 'active' THEN 'internship' ELSE 'social' END;
      UPDATE jobs SET department = '平台 50%_!' WHERE status = 'closed';
    `);
    expect(
      repository.query({ recruitmentCategory: 'internship', search: '工程师', page: 2 }),
    ).toMatchObject({ total: 1, page: 1, items: [{ title: 'Agent 开发工程师' }] });
    expect(
      repository.query({ recruitmentCategory: 'social', search: '50%_!', page: 1 }),
    ).toMatchObject({ total: 1, items: [{ title: '推荐算法工程师' }] });

    const firstPage = repository.query({ limit: 1 });
    expect(firstPage.items[0]?.id).toBe('018f0000-0000-7000-8000-000000000040');
    expect(firstPage.nextCursor).not.toBeNull();
    if (!firstPage.nextCursor) throw new Error('Expected a cursor for the second page.');
    const secondPage = repository.query({ limit: 1, cursor: firstPage.nextCursor });
    expect(secondPage.items[0]?.id).toBe('018f0000-0000-7000-8000-000000000041');
    expect(secondPage.nextCursor).toBeNull();

    expect(repository.get(parseId('018f0000-0000-7000-8000-000000000040', 'Job'))).toMatchObject({
      companyName: 'Fixture',
      title: 'Agent 开发工程师',
      description: '建设大模型 Agent 应用',
      locations: ['北京'],
    });
    expect(
      new SqliteCompanyLookupRepository(handle.client).findBySelector('fixture'),
    ).toMatchObject({
      id: '018f0000-0000-7000-8000-000000000001',
    });
    // 默认按来源发布时间从新到旧，数字页与游标页均不能沿用本地更新时间顺序。
    handle.client
      .prepare(
        "UPDATE jobs SET published_at = CASE external_job_id WHEN 'query-job-1' THEN 100 ELSE 200 END",
      )
      .run();
    const newest = repository.query({ limit: 1 });
    expect(newest.items[0]?.publishedAt).toBe(200);
    if (!newest.nextCursor) throw new Error('Expected a publication cursor');
    expect(repository.query({ limit: 1, cursor: newest.nextCursor }).items[0]?.publishedAt).toBe(
      100,
    );
    expect(repository.query({ search: '工程师', page: 1, pageSize: 1 }).items[0]?.publishedAt).toBe(
      200,
    );
    expect(repository.query({ sort: 'updated_desc', limit: 1 }).items[0]?.publishedAt).toBe(100);
  });

  it('requires a profile for score filters and returns matching scores', async () => {
    const handle = await setup();
    seedSync(handle);
    const normalized = makeNormalizedJob();
    new SqliteUnitOfWork(handle.client).run(({ jobs }) => {
      jobs.persistMutation({
        decision: createDecision(normalized),
        jobId: parseId('018f0000-0000-7000-8000-000000000050', 'Job'),
        revisionId: '018f0000-0000-7000-8000-000000000051',
        statusEventId: '018f0000-0000-7000-8000-000000000052',
        sourcePayloadHash: parseContentHash('a'.repeat(64)),
        sourceUrl: 'https://example.com/job/1',
        normalizerVersion: '1',
        syncRunId: parseId('018f0000-0000-7000-8000-000000000010', 'SyncRun'),
        observedAt: utcInstant(1),
      });
    });
    handle.client.exec(`
      INSERT INTO candidate_profiles (id, name, created_at, updated_at)
      VALUES ('018f0000-0000-7000-8000-000000000053', 'Fixture', 1, 1);
      WITH profile_input (id, profile_id, version_no, profile_json, content_hash, is_current, created_at) AS (VALUES ('018f0000-0000-7000-8000-000000000054', '018f0000-0000-7000-8000-000000000053', 1, '{}', 'profile-hash', 1, 1))
INSERT INTO profile_versions (id,profile_id,version_no,content_hash,is_current,created_at,matching_constraints_json,basic_info_json,target_roles_json,intended_roles_json,preferences_json,education_json,work_experience_json,projects_json,works_json,competitions_json,certificates_json,languages_json,professional_skills,self_evaluation,skills_json,domains_json,years_of_experience,management_experience)
SELECT id,profile_id,version_no,content_hash,is_current,created_at,COALESCE(json_extract(profile_json,'$.matchingConstraints'),'{}'),COALESCE(json_extract(profile_json,'$.basicInfo'),'{}'),COALESCE(json_extract(profile_json,'$.targetRoles'),'[]'),COALESCE(json_extract(profile_json,'$.intendedRoles'),'[]'),COALESCE(json_extract(profile_json,'$.preferences'),'{}'),COALESCE(json_extract(profile_json,'$.education'),'[]'),COALESCE(json_extract(profile_json,'$.workExperience'),'[]'),COALESCE(json_extract(profile_json,'$.projects'),'[]'),COALESCE(json_extract(profile_json,'$.works'),'[]'),COALESCE(json_extract(profile_json,'$.competitions'),'[]'),COALESCE(json_extract(profile_json,'$.certificates'),'[]'),COALESCE(json_extract(profile_json,'$.languages'),'[]'),json_extract(profile_json,'$.professionalSkills'),json_extract(profile_json,'$.selfEvaluation'),COALESCE(json_extract(profile_json,'$.skills'),'[]'),COALESCE(json_extract(profile_json,'$.domains'),'[]'),json_extract(profile_json,'$.yearsOfExperience'),json_extract(profile_json,'$.managementExperience') FROM profile_input;

      INSERT INTO job_metadata(id,job_id,name,value,created_at,updated_at) VALUES ( '018f0000-0000-7000-8000-000000000056',(SELECT id FROM jobs WHERE content_id='018f0000-0000-7000-8000-000000000051'),'match_result',json_object('content_id','018f0000-0000-7000-8000-000000000051','profile_version_id','018f0000-0000-7000-8000-000000000054','enrichment_id',NULL,'rules_hash','fixture','filter_status','eligible','total_score',88,'input_hash','input-hash','components',json((SELECT json_group_array(json_object('dimension',json_extract(c.value,'$.dimension'),'score',json_extract(c.value,'$.score'),'max_score',json_extract(c.value,'$.maximumScore'))) FROM json_each('[]') c WHERE json_extract(c.value,'$.dimension')!='model')),'risk_results',json((SELECT json_group_array(json_extract(r.value,'$.ruleId')) FROM json_each('[]') r WHERE json_extract(r.value,'$.status')='fail')),'unknown_rules',json((SELECT json_group_array(json_extract(r.value,'$.ruleId')) FROM json_each('[]') r WHERE json_extract(r.value,'$.status')='unknown')),'model',NULL),1,1 );
    `);

    const repository = new SqliteJobQueryRepository(
      handle.client,
      new SqliteJobScoreReader(handle.client),
    );
    expect(() => repository.query({ minimumScore: 80 })).toThrow(/require profileVersionId/);
    const page = repository.query({
      minimumScore: 80,
      profileVersionId: parseId('018f0000-0000-7000-8000-000000000054', 'ProfileVersion'),
      sort: 'score_desc',
    });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.score).toBe(88);
    const search = page.items[0]?.title;
    if (!search) throw new Error('Expected a scored job.');
    const profileVersionId = parseId('018f0000-0000-7000-8000-000000000054', 'ProfileVersion');
    // 时间排序的评分只装饰当页记录，搜索计数和越界回落不依赖评分。
    for (const sort of ['published_desc', 'updated_desc'] as const) {
      expect(repository.query({ profileVersionId, page: 1, sort })).toMatchObject({
        total: 1,
        items: [{ score: 88 }],
      });
      expect(
        repository.query({ profileVersionId, search, sort, page: 99, pageSize: 1 }),
      ).toMatchObject({ total: 1, page: 1, items: [{ score: 88 }] });
    }
    expect(
      repository.query({
        search,
        page: 99,
        pageSize: 1,
        minimumScore: 80,
        profileVersionId: parseId('018f0000-0000-7000-8000-000000000054', 'ProfileVersion'),
        sort: 'score_desc',
      }),
    ).toMatchObject({ total: 1, page: 1, items: page.items });
    // 评分只属于当前内容；改版后旧评分既不展示，也不参与最低分筛选。
    handle.client
      .prepare('UPDATE jobs SET content_id = ? WHERE id = ?')
      .run('018f0000-0000-7000-8000-000000000057', page.items[0]?.id);
    expect(repository.query({ profileVersionId, page: 1 })).toMatchObject({
      total: 1,
      items: [{ score: null }],
    });
    expect(repository.query({ profileVersionId, minimumScore: 80, page: 1 })).toMatchObject({
      total: 0,
      items: [],
    });
  });
});

/** 新职位夹具必须产生创建决策，拒绝将未变更决策交给写入端口。 */
function createDecision(
  normalized: NormalizedJob,
): Extract<ReturnType<typeof decideJobMerge>, { readonly type: 'create' }> {
  const decision = decideJobMerge(null, normalized);
  if (decision.type !== 'create') throw new Error('Expected create decision');
  return decision;
}
