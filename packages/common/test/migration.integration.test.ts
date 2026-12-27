import path from 'node:path';
import Database from 'better-sqlite3';
import * as health from '@jobhunter/common/persistence/health';
import { periodicConfigProjection } from '../src/persistence/periodic-config.js';
import { SqliteBackupOperations } from '../src/persistence/backup-operations.js';
import {
  acquireTaskServiceLock,
  withTaskServiceOwnership,
} from '../src/persistence/task-service-lock.js';
import { access, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { SqliteModelRequestRepository } from '../src/persistence/model-request-repository.js';
import { modelBillingSchema } from '../src/contracts/model-usage.js';
import {
  openSqliteDatabase,
  type SqliteDatabaseHandle,
} from '@jobhunter/common/persistence/connection';
import { contentHash } from '@jobhunter/common/domain';

// 保留真实迁移行为，同时验证普通重连不会调用执行器。
vi.mock('drizzle-orm/better-sqlite3/migrator', { spy: true });

const dataRoots: Awaited<ReturnType<typeof createTemporaryDataRoot>>[] = [];
const handles: SqliteDatabaseHandle[] = [];

/** 迁移断言分别读取单值、整行或全部记录，保留 SQLite 返回值形态。 */
function scalar(db: SqliteDatabaseHandle, sql: string, ...args: unknown[]): unknown {
  return db.client
    .prepare(sql)
    .pluck()
    .get(...args);
}
function selectRow(db: SqliteDatabaseHandle, sql: string, ...args: unknown[]): unknown {
  return db.client.prepare(sql).get(...args);
}
function selectRows(db: SqliteDatabaseHandle, sql: string, ...args: unknown[]): unknown[] {
  return db.client.prepare(sql).all(...args);
}

it('upgrades the job publication access path without changing business records', async () => {
  const old = await openBefore(67);
  old.client.exec("INSERT INTO candidate_profiles VALUES('index-profile','保留的档案',1,1)");
  const indexes = (db: SqliteDatabaseHandle): unknown[] =>
    db.client.prepare("SELECT name FROM sqlite_master WHERE type='index'").pluck().all();
  expect(indexes(old)).not.toContain('jobs_category_published_page_idx');
  const upgraded = upgrade(old);
  const names = indexes(upgraded);
  expect(names).toEqual(
    expect.arrayContaining([
      'jobs_category_published_page_idx',
      'jobs_dashboard_recent_idx',
      'tasks_sync_latest_idx',
      'tasks_root_status_idx',
      'tasks_created_type_idx',
      'job_metadata_profile_content_idx',
      'jobs_source_category_status_idx',
    ]),
  );
  expect(names).not.toContain('tasks_detail_batch_idx');
  expect(selectRows(upgraded, 'SELECT * FROM candidate_profiles')).toEqual([
    { id: 'index-profile', name: '保留的档案', created_at: 1, updated_at: 1 },
  ]);
  expect(upgraded.client.pragma('foreign_key_check')).toEqual([]);
});

it('moves durable polish suggestions out of diagnostics and disables automatic conversation replay', async () => {
  const old = await openBefore(63);
  old.client.exec(`
    INSERT INTO candidate_profiles VALUES('profile','候选人',1,1);
    INSERT INTO profile_versions(id,profile_id,version_no,content_hash,is_current,created_at)
      VALUES('version','profile',1,'hash',1,1);
    INSERT INTO agent_runs(id,agent_key,definition_hash,model_config_hash,input_hash,cache_key,status,output_json,started_at,finished_at)
      VALUES('polish-run','resume-polish','definition','model','input','polish-key','succeeded','{"workExperience":null,"projects":[["建议"]]}',1,2);
    INSERT INTO tasks(id,task_type,private_state,public_state,status,idempotency_key,max_attempts,available_at,created_at)
      VALUES('polish-task','resume.polish','{"suggestionId":"suggestion","sourceVersionId":"version"}','{"agentRunId":"polish-run"}','succeeded','polish',3,1,1);
    INSERT INTO tasks(id,task_type,private_state,status,idempotency_key,attempt_count,max_attempts,available_at,created_at)
      VALUES('reply-task','ai.reply','{}','pending','reply',1,3,1,1);
  `);
  const upgraded = upgrade(old);
  expect(
    selectRow(upgraded, 'SELECT id,profile_version_id,result_json FROM resume_polish_suggestions'),
  ).toEqual({
    id: 'suggestion',
    profile_version_id: 'version',
    result_json: '{"workExperience":null,"projects":[["建议"]]}',
  });
  expect(
    scalar(upgraded, "SELECT output_json FROM agent_runs WHERE id='polish-run'"),
  ).not.toBeNull();
  expect(selectRow(upgraded, "SELECT status FROM tasks WHERE id='reply-task'")).toEqual({
    status: 'failed',
  });
  upgraded.client.exec("DELETE FROM candidate_profiles WHERE id='profile'");
  expect(scalar(upgraded, 'SELECT count(*) FROM resume_polish_suggestions')).toBe(0);
  expect(upgraded.client.pragma('foreign_key_check')).toEqual([]);
});

it('expands profile fields and migrates only the latest answer into durable AI messages', async () => {
  const old = await openBefore(57);
  old.client.exec(`
    INSERT INTO candidate_profiles VALUES('profile','候选人',1,1);
    INSERT INTO profile_versions(id,profile_id,version_no,extracted_json,effective_json,locked_paths_json,content_hash,is_current,created_at)
    VALUES('version','profile',1,'{}','{"basicInfo":{"name":"测试"},"projects":[{"name":"项目"}],"professionalSkills":"TypeScript","yearsOfExperience":2,"managementExperience":false}','["/projects"]','${'a'.repeat(64)}',1,1);
    INSERT INTO project_dossiers(id,snapshot_id,source_profile_id,source_profile_version_id,project_index,project_json,content_hash,snapshot_created_at,revision,created_at,updated_at)
    VALUES('dossier','snapshot','profile','version',0,'{"name":"项目"}','${'b'.repeat(64)}',1,0,1,1);
    INSERT INTO drill_sessions(id,dossier_id,profile_key,profile_version,profile_definition_hash,capability_summary_json,status,context_revision,created_at,updated_at)
    VALUES('session','dossier','resume-only','v1','${'c'.repeat(64)}','{}','completed',2,1,5);
    INSERT INTO drill_turns(id,session_id,turn_no,status,context_hash,question,created_at,updated_at)
    VALUES('question','session',1,'ready','${'d'.repeat(64)}','介绍项目',1,4);
    INSERT INTO drill_answer_revisions VALUES('answer-old','question',1,'旧回答','${'e'.repeat(64)}','first',2);
    INSERT INTO drill_answer_revisions VALUES('answer-latest','question',2,'最新回答','${'f'.repeat(64)}','second',3);
  `);
  const db = upgrade(old);
  expect(selectRows(db, 'SELECT role,content,sequence FROM ai_messages ORDER BY sequence')).toEqual(
    [
      { role: 'assistant', content: '介绍项目', sequence: 1 },
      { role: 'user', content: '最新回答', sequence: 2 },
    ],
  );
  expect(selectRow(db, 'SELECT prompt_id,title FROM ai_sessions')).toEqual({
    prompt_id: 'cd58e83d-63a2-41c1-ab40-bcefa29cd1b1',
    title: '项目',
  });
  expect(
    scalar(
      db,
      'SELECT profile_project_id FROM projects JOIN ai_sessions ON ai_sessions.project_id=projects.id',
    ),
  ).toBe('profile:project:0');
  expect(
    selectRow(
      db,
      'SELECT professional_skills,years_of_experience,management_experience FROM profile_versions',
    ),
  ).toEqual({
    professional_skills: 'TypeScript',
    years_of_experience: 2,
    management_experience: 0,
  });
  const columns = (db.client.pragma('table_info(profile_versions)') as { name: string }[]).map(
    (row) => row.name,
  );
  for (const name of ['effective_json', 'extracted_json', 'locked_paths_json'])
    expect(columns).not.toContain(name);
  for (const name of [
    'drill_sessions',
    'drill_turns',
    'drill_answer_revisions',
    'project_knowledge_items',
  ])
    expect(selectRow(db, 'SELECT name FROM sqlite_master WHERE name=?', name)).toBeUndefined();
  expect(
    selectRow(db, "SELECT name FROM sqlite_master WHERE name='project_dossiers'"),
  ).toBeUndefined();
  expect(scalar(db, 'SELECT count(*) FROM ai_messages')).toBe(2);
  expect(db.client.pragma('foreign_key_check')).toEqual([]);
  expect(db.client.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
});

it('migrates research checkpoints into tasks without coupling accepted experiences to task retention', async () => {
  const old = await openBefore(60);
  old.client.exec(`
    INSERT INTO files(id,kind,name,state,revision,properties_json,created_at,updated_at)
    VALUES('asset','interview_research','bundle.json','accepted',0,'{}',1,1);
    INSERT INTO experience_research_requests(id,brief_json,request_fingerprint,prompt_hash,schema_version,
      prompt_file_id,prompt_file_version_no,schema_file_id,schema_file_version_no,bundle_file_id,bundle_file_version_no,state,revision,created_at,updated_at)
    VALUES('research','{}','${'a'.repeat(64)}','hash','v2','asset',1,'asset',1,'asset',1,'completed',2,1,3);
    INSERT INTO interview_experiences(id,file_id,sequence_no,source_type,review_status,research_request_id,source_url,source_title,source_retrieved_at,verification_status)
    VALUES('experience','asset',1,'community','accepted','research','https://example.com/interview','来源','2026-11-06T00:00:00Z','unverified');
    INSERT INTO interview_question_entries(id,experience_id,sequence_no,question) VALUES('question','experience',1,'如何设计事务？');
  `);
  const upgraded = upgrade(old);
  expect(
    selectRow(
      upgraded,
      "SELECT status,json_extract(private_state,'$.research.revision') AS revision FROM tasks WHERE id='research'",
    ),
  ).toEqual({ status: 'succeeded', revision: 2 });
  expect(
    selectRow(upgraded, "SELECT name FROM sqlite_master WHERE name='experience_research_requests'"),
  ).toBeUndefined();
  upgraded.client.prepare("DELETE FROM tasks WHERE id='research'").run();
  expect(
    selectRow(
      upgraded,
      "SELECT research_task_id,review_status FROM interview_experiences WHERE id='experience'",
    ),
  ).toEqual({ research_task_id: null, review_status: 'accepted' });
  expect(scalar(upgraded, 'SELECT count(*) FROM interview_question_entries')).toBe(1);
  expect(upgraded.client.pragma('foreign_key_check')).toEqual([]);
});

it('retires unfinished legacy model tasks and removes advice-only recovery inputs', async () => {
  const old = await openBefore(61);
  old.client
    .exec(`INSERT INTO tasks(id,task_type,private_state,status,idempotency_key,max_attempts,available_at,created_at)
 VALUES('understanding','job.enrich','{}','pending','old-understanding',1,1,1),
 ('advice','match.advise','{}','running','old-advice',1,1,1),
 ('history','match.advise','{}','succeeded','history',1,1,1),
 ('score','match.score-job','{"resumeMatchResultId":"old-match","mode":"llm"}','failed','score',3,1,1);`);
  const db = upgrade(old);
  expect(selectRows(db, "SELECT status FROM tasks WHERE id IN ('understanding','advice')")).toEqual(
    [{ status: 'cancelled' }, { status: 'cancelled' }],
  );
  expect(scalar(db, "SELECT status FROM tasks WHERE id='history'")).toBe('succeeded');
  expect(
    JSON.parse(String(scalar(db, "SELECT private_state FROM tasks WHERE id='score'"))),
  ).toEqual({ mode: 'llm' });
  expect(db.client.pragma('foreign_key_check')).toEqual([]);
});

it('backs up a legacy database without applying pending migrations to the source or snapshot', async () => {
  const root = await createTemporaryDataRoot('jobhunter-before-upgrade-backup-');
  dataRoots.push(root);
  const dataRoot = path.join(root.path, 'data');
  const folder = await migrationsBefore(root.path, 'legacy', 56);
  openSqliteDatabase({ dataRoot, migrationsFolder: folder }).close();
  const destination = path.join(root.path, 'backup');
  await new SqliteBackupOperations(dataRoot).create(destination);
  // 备份是升级前的回退依据，源库和快照都应保留旧表与旧迁移位置。
  for (const directory of [dataRoot, destination]) {
    const database = new Database(path.join(directory, 'jobhunter.sqlite'), { readonly: true });
    try {
      expect(
        database.prepare("SELECT name FROM sqlite_master WHERE name='sync_runs'").pluck().get(),
      ).toBe('sync_runs');
      expect(database.prepare('SELECT count(*) FROM __drizzle_migrations').pluck().get()).toBe(56);
      expect(database.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    } finally {
      database.close();
    }
  }
});

it('同一来源完成和失败的历史详情合为一批，保留失败位置和恢复信息', async () => {
  const old = await openBefore(72);
  const insert = old.client
    .prepare(`INSERT INTO tasks(id,task_type,private_state,status,idempotency_key,attempt_count,available_at,created_at,error_summary)
    VALUES(?,'source.job-detail',?,?,?,1,1,1,?)`);
  for (const id of ['one', 'two'])
    insert.run(
      id,
      JSON.stringify({ sourceId: 's', runId: 'r', discovered: { externalJobId: id } }),
      id === 'one' ? 'succeeded' : 'failed',
      id,
      id === 'two' ? '失败' : null,
    );
  const upgraded = upgrade(old);
  const rows = selectRows(
    upgraded,
    "SELECT id,status,private_state,public_state FROM tasks WHERE task_type='source.job-detail'",
  ) as { private_state: string; public_state: string }[];
  expect(rows).toMatchObject([{ id: 'one', status: 'failed' }]);
  expect(JSON.parse(rows[0]?.private_state ?? '{}')).toEqual({
    sourceId: 's',
    runId: 'r',
    items: [{ discovered: { externalJobId: 'one' } }, { discovered: { externalJobId: 'two' } }],
  });
  expect(JSON.parse(rows[0]?.public_state ?? '{}')).toEqual({
    completed: [0],
    failures: [{ index: 1, message: '失败' }],
  });
});

it('合并采集摘要，观察指向主任务，撤销执行权后释放来源', async () => {
  const old = await openBefore(56);
  old.client.exec(`
    INSERT INTO companies(id,slug,name,aliases_json,enabled,created_at,updated_at) VALUES('company','company','Fixture','[]',1,1,1);
    INSERT INTO source_channels(id,company_id,channel,slug,enabled,created_at,updated_at) VALUES('channel','company','social','fixture-social',1,1,1);
    INSERT INTO job_sources(id,company_id,channel_id,slug,adapter_key,base_url,config_json,sync_policy_version,sync_policy_json,enabled,support_status,health_status,consecutive_failures,created_at,updated_at)
      VALUES('source','company','channel','fixture','fixture','https://example.com','{}','v1','{}',1,'supported','healthy',0,1,1);
    INSERT INTO tasks(id,task_type,private_state,public_state,status,idempotency_key,attempt_count,max_attempts,available_at,created_at)
      VALUES('parent','source.sync','{"sourceId":"source","trigger":"manual"}','{"runId":"scan"}','succeeded','parent',3,5,1,1);
    INSERT INTO sync_runs(id,source_id,trigger,status,coverage,adapter_version,normalizer_version,sync_policy_version,source_config_hash,stats_json,started_at,finished_at)
      VALUES('scan','source','manual','partial','partial','v1','v1','v1','hash','{"discovered":2}',1,2);
    INSERT INTO jobs(id,company_id,source_id,external_job_id,title,locations_json,description,detail_url,apply_url,status,missing_count,content_hash,first_seen_at,last_seen_at,created_at,updated_at)
      VALUES('job','company','source','job','Fixture','[]','Fixture','https://example.com','https://example.com','active',0,'${'a'.repeat(64)}',1,1,1,1);
    INSERT INTO job_observations(job_id,sync_run_id,observed_at) VALUES('job','scan',2);
    INSERT INTO job_observations(job_id,platform_task_id,observed_at) VALUES('job','parent',3);
    INSERT INTO sync_seen_jobs(sync_run_id,job_id) VALUES('scan','job');
  `);
  const db = upgrade(old);
  expect(selectRow(db, "SELECT name FROM sqlite_master WHERE name='sync_runs'")).toBeUndefined();
  expect(
    selectRow(
      db,
      "SELECT parent_task_id,status,json_extract(public_state,'$.scans.source.status') AS scan_status,json_extract(public_state,'$.scans.source.stats.discovered') AS discovered FROM tasks WHERE id='parent'",
    ),
  ).toEqual({
    parent_task_id: null,
    status: 'succeeded',
    scan_status: 'partial',
    discovered: 2,
  });
  expect(scalar(db, "SELECT attempt_count FROM tasks WHERE id='parent'")).toBe(3);
  expect(selectRows(db, 'SELECT * FROM job_observations ORDER BY observed_at')).toEqual([
    { job_id: 'job', task_id: 'parent', observed_at: 2, platform_task_id: null },
    { job_id: 'job', task_id: null, observed_at: 3, platform_task_id: 'parent' },
  ]);
  expect(() =>
    db.client.exec(
      "INSERT INTO job_observations(job_id,platform_task_id,observed_at) VALUES('job','parent',4)",
    ),
  ).toThrow(/UNIQUE/);
  expect(
    selectRows(
      db,
      'EXPLAIN QUERY PLAN SELECT job_id FROM job_observations WHERE platform_task_id=?',
      'parent',
    )
      .map((row) => (row as { detail: string }).detail)
      .join(' '),
  ).toContain('job_observations_platform_idx');
  expect(db.client.pragma('foreign_key_check')).toEqual([]);
  db.client
    .exec(`UPDATE tasks SET status='running',lease_owner='attempt-4',lease_expires_at=100 WHERE id='parent';
    UPDATE job_sources SET active_sync_task_id='parent' WHERE id='source';
    UPDATE tasks SET status='pending',lease_owner=NULL,available_at=4 WHERE id='parent';`);
  expect(scalar(db, 'SELECT active_sync_task_id FROM job_sources')).toBeNull();
  expect(scalar(db, "SELECT count(*) FROM tasks WHERE task_type='source.scan'")).toBe(0);
  expect(db.client.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const handle of handles.splice(0)) handle.close();
  await Promise.all(dataRoots.splice(0).map((root) => root.cleanup()));
});

it('moves periodic configuration into settings without losing due progress or queued tasks', async () => {
  const legacy = await openBefore(54);
  legacy.client.exec(`
    INSERT INTO schedules(id,schedule_key,task_type,payload_json,cron_expression,timezone,
      enabled,next_run_at,last_enqueued_at,created_at,updated_at)
    VALUES ('periodic-id','fixture.daily','fixture.task','{"sourceId":"fixture"}',
      '0 9 * * *','Asia/Shanghai',1,2000,1000,10,20);
    INSERT INTO tasks(id,task_type,payload_json,status,idempotency_key,schedule_id,
      attempt_count,max_attempts,available_at,created_at)
    VALUES('queued-task','fixture.task','{}','pending','schedule:fixture.daily:1000',
      'periodic-id',2,5,1000,10);
  `);
  const current = upgrade(legacy);
  expect(
    selectRow(current, "SELECT name FROM sqlite_master WHERE name = 'schedules'"),
  ).toBeUndefined();
  expect(
    selectRow(current, "SELECT name FROM pragma_table_info('tasks') WHERE name = 'schedule_id'"),
  ).toBeUndefined();
  expect(
    selectRow(
      current,
      `SELECT id, next_run_at, last_enqueued_at, timezone, payload_json FROM ${periodicConfigProjection}`,
    ),
  ).toEqual({
    id: 'periodic-id',
    next_run_at: 2000,
    last_enqueued_at: 1000,
    timezone: 'Asia/Shanghai',
    payload_json: '{"sourceId":"fixture"}',
  });
  expect(
    selectRow(current, 'SELECT id, status, attempt_count, idempotency_key FROM tasks'),
  ).toEqual({
    id: 'queued-task',
    status: 'pending',
    attempt_count: 2,
    idempotency_key: 'schedule:fixture.daily:1000',
  });
  expect(current.client.pragma('foreign_key_check')).toEqual([]);
  expect(current.client.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
});

it('checks new databases and explicit verification but avoids full scans on ordinary reopen', async () => {
  const integrity = vi.spyOn(health, 'assertDatabaseIntegrity');
  vi.mocked(migrate).mockClear();
  const first = await openTestDatabase();
  expect(migrate).toHaveBeenCalledTimes(1);
  expect(integrity).toHaveBeenCalledTimes(1);
  first.client.exec(
    "INSERT INTO companies(id,slug,name,aliases_json,enabled,created_at,updated_at) VALUES ('company','fixture','Fixture','[]',1,1,1)",
  );
  const count = scalar(first, 'SELECT COUNT(*) FROM __drizzle_migrations');
  first.close();
  const reopened = openSqliteDatabase({ dataRoot: first.dataRoot });
  handles.push(reopened);
  expect(integrity).toHaveBeenCalledTimes(1);
  expect(scalar(reopened, "SELECT name FROM companies WHERE slug = 'fixture'")).toBe('Fixture');
  expect(scalar(reopened, 'SELECT COUNT(*) FROM __drizzle_migrations')).toBe(count);
  reopened.close();
  const checked = openSqliteDatabase({ dataRoot: first.dataRoot, checkIntegrity: true });
  handles.push(checked);
  expect(integrity).toHaveBeenCalledTimes(2);
  expect(migrate).toHaveBeenCalledTimes(1);
});

it('blocks schema upgrades while a service owns the data root and permits its startup migration', async () => {
  const legacy = await openBefore(55);
  legacy.close();
  const release = acquireTaskServiceLock(legacy.dataRoot);
  if (!release) throw new Error('Expected service ownership');
  try {
    expect(() => openSqliteDatabase({ dataRoot: legacy.dataRoot })).toThrow(
      'Database upgrade requires stopping the current Web/CLI host',
    );
    const unchanged = openSqliteDatabase({ dataRoot: legacy.dataRoot, runMigrations: false });
    handles.push(unchanged);
    expect(
      selectRow(unchanged, "SELECT name FROM pragma_table_info('tasks') WHERE name='payload_json'"),
    ).toBeDefined();
    unchanged.close();
    const owned = withTaskServiceOwnership(legacy.dataRoot, () =>
      openSqliteDatabase({ dataRoot: legacy.dataRoot }),
    );
    handles.push(owned);
    expect(
      selectRow(owned, "SELECT name FROM pragma_table_info('tasks') WHERE name='private_state'"),
    ).toBeDefined();
    owned.close();
    // 同版本普通客户端仍允许连接，不把日常查询误判为迁移。
    const query = openSqliteDatabase({ dataRoot: legacy.dataRoot });
    handles.push(query);
    query.close();
  } finally {
    release();
  }
});

it('preserves task input, checkpoints and indexed relations when renaming task states', async () => {
  const legacy = await openBefore(55);
  const payload = JSON.stringify({ sourceId: 'source', runId: 'scan', externalJobId: 'job' });
  const checkpoint = JSON.stringify({ stage: 'scoring', saved: 4 });
  legacy.client
    .prepare(
      `INSERT INTO tasks
    (id,task_type,payload_json,result_json,status,idempotency_key,attempt_count,max_attempts,available_at,created_at)
    VALUES('task','source.job-detail',?,?,'pending','task',2,5,1,1)`,
    )
    .run(payload, checkpoint);
  const current = upgrade(legacy);
  expect(
    selectRow(
      current,
      'SELECT private_state,public_state,source_id,source_run_id,attempt_count FROM tasks',
    ),
  ).toEqual({
    private_state: payload,
    public_state: checkpoint,
    source_id: 'source',
    source_run_id: 'scan',
    attempt_count: 2,
  });
  expect(
    selectRows(
      current,
      "SELECT name FROM pragma_table_info('tasks') WHERE name IN ('payload_json','result_json')",
    ),
  ).toEqual([]);
  // 列重命名还必须更新既有 JSON 关系投影触发器，不能只迁移旧行。
  current.client
    .prepare('UPDATE tasks SET private_state = ? WHERE id = ?')
    .run(JSON.stringify({ sourceId: 'next-source', runId: 'next-scan' }), 'task');
  expect(selectRow(current, 'SELECT source_id,source_run_id FROM tasks')).toEqual({
    source_id: 'next-source',
    source_run_id: 'next-scan',
  });
  expect(current.client.pragma('foreign_key_check')).toEqual([]);
  expect(current.client.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
});

/** 构造测试输入或执行断言的辅助逻辑。 */
async function openTestDatabase(): Promise<SqliteDatabaseHandle> {
  const dataRoot = await createTemporaryDataRoot('jobhunter-db-');
  dataRoots.push(dataRoot);
  const handle = openSqliteDatabase({ dataRoot: dataRoot.path, busyTimeoutMs: 2_500 });
  handles.push(handle);
  return handle;
}

/** 以指定编号之前的真实迁移建立独立历史库。 */
async function openBefore(index: number): Promise<SqliteDatabaseHandle> {
  const root = await createTemporaryDataRoot('jobhunter-upgrade-');
  dataRoots.push(root);
  const migrationsFolder = await migrationsBefore(root.path, 'before', index);
  const handle = openSqliteDatabase({ dataRoot: root.path, migrationsFolder });
  handles.push(handle);
  return handle;
}

/** 释放旧连接，经正式启动入口升级到当前结构。 */
function upgrade(previous: SqliteDatabaseHandle): SqliteDatabaseHandle {
  previous.close();
  const current = openSqliteDatabase({ dataRoot: previous.dataRoot });
  handles.push(current);
  return current;
}

/** 从真实迁移目录复制指定范围的 SQL 和对应日志。 */
async function migrationsBefore(
  root: string,
  directoryName: string,
  firstExcludedIndex: number,
): Promise<string> {
  const folder = path.join(root, directoryName);
  const metadataFolder = path.join(folder, 'meta');
  await mkdir(metadataFolder, { recursive: true });
  const journal = JSON.parse(
    await readFile(new URL('../migrations/legacy/meta/_journal.json', import.meta.url), 'utf8'),
  ) as {
    readonly version: string;
    readonly dialect: string;
    readonly entries: readonly { readonly idx: number; readonly tag: string }[];
  };
  const entries = journal.entries.filter((entry) => entry.idx < firstExcludedIndex);
  await Promise.all(
    entries.map((entry) =>
      copyFile(
        new URL(`../migrations/legacy/${entry.tag}.sql`, import.meta.url),
        path.join(folder, `${entry.tag}.sql`),
      ),
    ),
  );
  await writeFile(
    path.join(metadataFolder, '_journal.json'),
    JSON.stringify({ ...journal, entries }, null, 2),
  );
  return folder;
}

describe('SQLite migrations and capabilities', () => {
  it('migrates populated current job metadata and preserves independent IDs and model reasons', async () => {
    const legacy = await openBefore(53);
    legacy.client.exec(`
      INSERT INTO candidate_profiles(id,name,created_at,updated_at) VALUES('p','Fixture',1,1);
      INSERT INTO profile_versions(id,profile_id,version_no,extracted_json,effective_json,content_hash,is_current,created_at) VALUES('pv','p',1,'{}','{}','hash',1,1);
      INSERT INTO companies
        (id, slug, name, aliases_json, enabled, created_at, updated_at)
      VALUES ('retention-company', 'retention-company', 'Company', '[]', 1, 1, 1);
      INSERT INTO source_channels
        (id, company_id, channel, slug, enabled, created_at, updated_at)
      VALUES ('retention-channel', 'retention-company', 'social', 'retention-channel', 1, 1, 1);
      INSERT INTO job_sources
        (id, company_id, channel_id, slug, adapter_key, coverage_role, base_url, config_json,
         sync_policy_version, sync_policy_json, enabled, support_status, health_status,
         consecutive_failures, created_at, updated_at)
      VALUES ('retention-source', 'retention-company', 'retention-channel', 'retention-source',
              'retention.source', 'required', 'https://example.com', '{}', 'v1', '{}', 1,
              'supported', 'healthy', 0, 1, 1);
      INSERT INTO jobs
        (id, company_id, source_id, external_job_id, title, locations_json, description,
         detail_url, apply_url, status, missing_count, content_hash, first_seen_at, last_seen_at,
         created_at, updated_at)
      VALUES ('retention-job', 'retention-company', 'retention-source', 'job', 'Engineer', '[]',
              'Build systems', 'https://example.com/job', 'https://example.com/job', 'active', 0,
              'job-hash', 1, 1, 1, 1);
      INSERT INTO job_revisions
        (id, job_id, revision_no, content_hash, normalizer_version, source_payload_hash,
         source_url, snapshot_json, change_set_json, created_at)
      VALUES ('retention-revision', 'retention-job', 1, 'revision-hash', 'v1',
              '${'a'.repeat(64)}', 'https://example.com/job', '{}', '[]', 1);
      INSERT INTO match_rulesets
        (id, definition_json, definition_hash, active, created_at)
      VALUES ('retention-ruleset', '{}', 'retention-rules-hash', 1, 1);

      INSERT INTO agent_runs(id,agent_key,definition_hash,model_config_hash,input_hash,cache_key,status,output_json,started_at) VALUES('agent','test','definition','model','input','cache','succeeded','{}',1);
      INSERT INTO job_enrichments(id,job_revision_id,agent_run_id,schema_version,content_hash,result_json,created_at) VALUES('enrich','retention-revision','agent','schema','hash','{}',2);
      INSERT INTO match_results(id,profile_version_id,job_revision_id,job_enrichment_id,ruleset_id,filter_status,total_score,model_score,components_json,risks_json,input_hash,created_at)
      VALUES('score','pv','retention-revision','enrich','retention-ruleset','uncertain',74,80,
      '[{"dimension":"role","score":60,"maximumScore":100,"matchedEvidence":[],"missingEvidence":["未命中"],"uncertainties":[]},{"dimension":"model","score":56,"maximumScore":70,"modelScore":80,"matchedEvidence":[{"source":"enrichment","path":"/fitScore","summary":"项目经历匹配"}],"missingEvidence":[],"uncertainties":[]}]',
      '[{"ruleId":"preference.role","status":"fail","evidence":[],"explanation":"未命中"},{"ruleId":"qualification.condition","status":"unknown","evidence":[],"explanation":"未设置"},{"ruleId":"preference.location","status":"pass","evidence":[],"explanation":"通过"}]','input',3);
      INSERT INTO match_advices(id,match_result_id,agent_run_id,schema_version,content_hash,result_json,created_at) VALUES('advice','score','agent','schema','hash','{}',4);
    `);
    const db = upgrade(legacy);
    const rows = selectRows(
      db,
      'SELECT id,name,value,created_at FROM job_metadata ORDER BY created_at',
    ) as { id: string; name: string; value: string; created_at: number }[];
    expect(rows.map((r) => r.id)).toEqual(['enrich', 'score', 'advice']);
    expect(JSON.parse(rows[1]?.value ?? '{}')).toMatchObject({
      components: [{ dimension: 'role', score: 60, max_score: 100 }],
      risk_results: ['preference.role'],
      unknown_rules: ['qualification.condition'],
      model: { score: 80, reasons: ['项目经历匹配'] },
    });
    expect(rows[1]?.value).not.toMatch(/未命中|未设置|matchedEvidence|explanation/);
    expect(scalar(db, "SELECT content_id FROM jobs WHERE id='retention-job'")).toBe(
      'retention-revision',
    );
    expect(db.client.pragma('foreign_key_check')).toEqual([]);
    db.client.prepare("DELETE FROM jobs WHERE id='retention-job'").run();
    expect(scalar(db, 'SELECT count(*) FROM job_metadata')).toBe(0);
  });

  it('merges populated interview storage without losing identities, evidence, children or cascade behavior', async () => {
    const legacy = await openBefore(49);
    // 1、在旧 Schema 建立完整引用链，快照和档案使用不同时间，避免迁移误覆盖。
    legacy.client.exec(`
      INSERT INTO resume_project_snapshots VALUES ('snapshot','profile','version',2,'{"name":"合成项目"}','${'a'.repeat(64)}',10);
      INSERT INTO project_dossiers VALUES ('dossier','snapshot',NULL,NULL,3,20,30);
      INSERT INTO drill_sessions(id,dossier_id,profile_key,profile_version,profile_definition_hash,capability_summary_json,material_bindings_json,status,context_revision,created_at,updated_at)
        VALUES ('session','dossier','docs-grounded','v1','${'b'.repeat(64)}','{}','[{"fileId":"018f0000-0000-7000-8000-000000000201","entityId":"018f0000-0000-7000-8000-000000000202","versionNo":1,"fileName":"architecture.md","contentHash":"${'e'.repeat(64)}"}]','active',4,40,50);
      INSERT INTO drill_turns(id,session_id,turn_no,status,context_hash,evidence_refs_json,created_at,updated_at)
        VALUES ('turn','session',1,'ready','${'c'.repeat(64)}','[{"kind":"resume_project","id":"snapshot"}]',60,70);
      INSERT INTO drill_answer_revisions VALUES ('answer','turn',1,'合成回答','${'d'.repeat(64)}','token',80);
      INSERT INTO project_knowledge_items VALUES ('knowledge','dossier','answer','fact','合成事实','合成',0,2,'active',90);
      INSERT INTO drill_coverage VALUES ('session','architecture_design','evidence_sufficient','["knowledge"]',100);
      INSERT INTO drill_coverage VALUES ('session','data_metrics','unasked','[]',101);
    `);
    const preservedTables = [
      'drill_sessions',
      'drill_turns',
      'drill_answer_revisions',
      'project_knowledge_items',
    ];
    const before = preservedTables.map((table) => selectRows(legacy, `SELECT * FROM ${table}`));
    legacy.close();
    // 2、升级只移动存储位置，快照证据 ID、修订号、材料绑定及子表内容均不变。
    const upgraded = openSqliteDatabase({
      dataRoot: legacy.dataRoot,
      migrationsFolder: await migrationsBefore(legacy.dataRoot, 'through-compact', 50),
    });
    handles.push(upgraded);
    expect(
      selectRows(
        upgraded,
        "SELECT name FROM sqlite_master WHERE name IN ('resume_project_snapshots','drill_coverage')",
      ),
    ).toEqual([]);
    expect(selectRow(upgraded, 'SELECT * FROM project_dossiers')).toMatchObject({
      id: 'dossier',
      snapshot_id: 'snapshot',
      project_index: 2,
      project_json: '{"name":"合成项目"}',
      snapshot_created_at: 10,
      created_at: 20,
      updated_at: 30,
      revision: 3,
    });
    const coverage = JSON.parse(
      scalar(upgraded, 'SELECT coverage_json FROM drill_sessions') as string,
    ) as unknown;
    expect(coverage).toEqual({
      architecture_design: {
        status: 'evidence_sufficient',
        evidenceItemIds: ['knowledge'],
        updatedAt: 100,
      },
      data_metrics: { status: 'unasked', evidenceItemIds: [], updatedAt: 101 },
    });
    for (const [index, table] of preservedTables.entries()) {
      const after = selectRows(upgraded, `SELECT * FROM ${table}`) as Record<string, unknown>[];
      if (table === 'drill_sessions') for (const row of after) delete row.coverage_json;
      expect(after).toEqual(before[index]);
    }
    expect(upgraded.client.pragma('foreign_key_check')).toEqual([]);
    // 3、再次打开不重复搬运；删除档案仍级联清理全部问答状态。
    const reopened = openSqliteDatabase({
      dataRoot: legacy.dataRoot,
      migrationsFolder: await migrationsBefore(legacy.dataRoot, 'through-compact-reopen', 50),
    });
    handles.push(reopened);
    expect(scalar(reopened, 'SELECT coverage_json FROM drill_sessions')).toBe(
      JSON.stringify(coverage),
    );
    reopened.client.prepare("DELETE FROM project_dossiers WHERE id='dossier'").run();
    for (const table of preservedTables)
      expect(scalar(reopened, `SELECT count(*) FROM ${table}`)).toBe(0);
  });

  it('rolls back interview storage migration instead of discarding an orphan snapshot', async () => {
    const legacy = await openBefore(49);
    legacy.client
      .prepare('INSERT INTO resume_project_snapshots VALUES (?,?,?,?,?,?,?)')
      .run('orphan', 'profile', 'version', 0, '{}', 'a'.repeat(64), 1);
    legacy.close();
    expect(() => openSqliteDatabase({ dataRoot: legacy.dataRoot })).toThrow();
    const unchanged = openSqliteDatabase({ dataRoot: legacy.dataRoot, runMigrations: false });
    handles.push(unchanged);
    expect(scalar(unchanged, 'SELECT count(*) FROM resume_project_snapshots')).toBe(1);
  });

  it('moves request snapshots without repricing and removes the duplicate array (USG-011)', async () => {
    const legacy = await openBefore(48);
    const billing = modelBillingSchema.parse({
      model: 'synthetic',
      requestedAt: 10,
      inputTokens: 100,
      outputTokens: 20,
      uncachedInputTokens: 10,
      cacheReadTokens: 80,
      cacheWriteTokens: 10,
      inputCostMicros: 1,
      outputCostMicros: 2,
      cacheReadCostMicros: 3,
      cacheWriteCostMicros: 4,
      totalCostMicros: 10,
      currency: 'CNY',
      pricingVersion: 'historic',
      period: 'off-peak',
      precision: 'reported',
      rates: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 },
      outputTokensPerSecond: 12.5,
      durationMs: 1700,
      firstTokenMs: 100,
    });
    legacy.client
      .prepare(
        `INSERT INTO agent_runs (id,agent_key,agent_version,prompt_version,model_config_hash,input_hash,cache_key,status,started_at,model_usage_json,input_tokens,estimated_cost_micros) VALUES ('old','test','1','1','m','i','c','failed',1,?,100,10)`,
      )
      .run(JSON.stringify([billing, { ...billing, totalCostMicros: null, rates: null }]));
    const before = selectRow(legacy, 'SELECT input_tokens, estimated_cost_micros FROM agent_runs');
    legacy.close();
    const upgraded = openSqliteDatabase({ dataRoot: legacy.dataRoot });
    expect(
      selectRow(upgraded, 'SELECT input_tokens, estimated_cost_micros FROM agent_runs'),
    ).toEqual(before);
    expect(
      selectRow(
        upgraded,
        "SELECT name FROM pragma_table_info('agent_runs') WHERE name = 'model_usage_json'",
      ),
    ).toBeUndefined();
    const calls = new SqliteModelRequestRepository(upgraded.client).listForRun('old');
    expect(calls).toMatchObject([billing, { ...billing, totalCostMicros: null, rates: null }]);
    expect(calls.map((call) => call.requestId)).toEqual(['legacy:old:0', 'legacy:old:1']);
    expect(calls[0]?.statusCode).toBeNull();
    upgraded.close();
    const reopened = openSqliteDatabase({ dataRoot: legacy.dataRoot });
    handles.push(reopened);
    expect(scalar(reopened, 'SELECT count(*) FROM model_requests')).toBe(2);
  });
  it('rolls back the ledger migration when an old snapshot is invalid (USG-011)', async () => {
    const legacy = await openBefore(48);
    legacy.client.exec(
      `INSERT INTO agent_runs (id,agent_key,agent_version,prompt_version,model_config_hash,input_hash,cache_key,status,started_at,model_usage_json) VALUES ('bad','test','1','1','m','i','c','failed',1,'[{}]')`,
    );
    legacy.close();
    expect(() => openSqliteDatabase({ dataRoot: legacy.dataRoot })).toThrow();
    const unchanged = openSqliteDatabase({ dataRoot: legacy.dataRoot, runMigrations: false });
    handles.push(unchanged);
    expect(scalar(unchanged, 'SELECT model_usage_json FROM agent_runs')).toBe('[{}]');
    expect(
      selectRow(unchanged, "SELECT name FROM sqlite_master WHERE name='model_requests'"),
    ).toBeUndefined();
  });
  it('adds nullable billing details without changing historical run amounts or output', async () => {
    const legacy = await openBefore(45);
    legacy.client.exec(`INSERT INTO agent_runs
      (id,agent_key,agent_version,prompt_version,model_config_hash,input_hash,cache_key,status,output_json,input_tokens,output_tokens,estimated_cost_micros,cost_currency,pricing_version,started_at,finished_at)
      VALUES ('old','test','1.0.0','v1','model','input','cache','succeeded','{"ok":true}',4842,13908,9071,'USD','cache-miss-assumed',1,2)`);
    const before = selectRow(legacy, 'SELECT * FROM agent_runs WHERE id=?', 'old') as Record<
      string,
      unknown
    >;
    const upgraded = upgrade(legacy);
    const facts = Object.fromEntries(
      Object.entries(before).filter(([key]) => !['agent_version', 'prompt_version'].includes(key)),
    );
    expect(selectRow(upgraded, 'SELECT * FROM agent_runs WHERE id=?', 'old')).toEqual({
      ...facts,
      definition_hash: 'historical:old',
      task_id: null,
      step_key: null,
      resource_key: null,
    });
  });
  it('resets legacy application events and rejects the removed activity type', async () => {
    const legacy = await openBefore(43);
    legacy.client
      .prepare(
        `INSERT INTO mail_message_refs (
          id, mailbox_key, provider_key, external_message_key, folder_id, received_at,
          content_version, processing_status, last_seen_at, created_at, updated_at
        ) VALUES ('mail-coding', 'personal', 'imap', 'INBOX:2', 'INBOX', 100,
          '1', 'accepted', 100, 100, 100)`,
      )
      .run();
    legacy.client
      .prepare(
        `INSERT INTO job_applications (
          id, company_name, role_title, status, revision, created_at, updated_at
        ) VALUES ('application-coding', '示例公司', '开发工程师', 'assessment', 1, 100, 100)`,
      )
      .run();
    legacy.client
      .prepare(
        `INSERT INTO application_events (
          id, application_id, sequence_no, mail_message_ref_id, source_content_hash,
          source_event_no, acceptance_kind, classifier_kind, classifier_version,
          event_type, effective_at, received_at, confidence, activity_type,
          deadline_local_date, time_precision, timezone_source, payload_json, created_at
        ) VALUES ('event-coding', 'application-coding', 1, 'mail-coding', ?, 1,
          'automatic', 'agent', 'legacy-agent', 'assessment_invited', 100, 100, 0.9,
          'coding_test', '2026-10-31', 'date_only', 'not_applicable', ?, 100)`,
      )
      .run(
        'c'.repeat(64),
        JSON.stringify({
          schedule: {
            activityType: 'coding_test',
            deadlineLocalDate: '2026-10-31',
          },
        }),
      );
    legacy.close();

    // 1、执行破坏性迁移；2、验证旧事件已清空；3、确认数据库拒绝旧类型。
    const upgraded = openSqliteDatabase({ dataRoot: legacy.dataRoot });
    handles.push(upgraded);
    expect(selectRow(upgraded, 'SELECT count(*) AS count FROM application_events')).toEqual({
      count: 0,
    });
    expect(() =>
      upgraded.client
        .prepare(
          `INSERT INTO application_events (
            id, application_id, sequence_no, mail_message_ref_id, source_content_hash,
            source_event_no, acceptance_kind, classifier_kind, classifier_version,
            event_type, effective_at, received_at, confidence, activity_type,
            payload_json, created_at
          ) VALUES ('event-coding-new', 'application-coding', 1, 'mail-coding', ?, 1,
            'automatic', 'agent', 'current-agent', 'assessment_invited', 100, 100, 0.9,
            'coding_test', '{}', 100)`,
        )
        .run('d'.repeat(64)),
    ).toThrow();
  });

  it('removes historical retry links while preserving tasks and source projections', async () => {
    const integrity = vi.spyOn(health, 'assertDatabaseIntegrity');
    const old = await openBefore(32);
    const insert = `INSERT INTO tasks
      (id, task_type, payload_json, status, idempotency_key, retry_of_task_id,
       max_attempts, available_at, created_at)
      VALUES (?, 'source.job-detail', ?, 'failed', ?, ?, 3, 0, 0)`;
    const payload = JSON.stringify({ sourceId: 'source', runId: 'run' });
    old.client.prepare(insert).run('root', payload, 'root', null);
    old.client.prepare(insert).run('retry', payload, 'retry', 'root');
    const current = upgrade(old);
    expect(integrity).toHaveBeenCalledTimes(2);
    current.client
      .prepare(
        `INSERT INTO tasks
        (id, task_type, private_state, status, idempotency_key,
         available_at, created_at)
        VALUES (?, 'source.job-detail', ?, 'failed', ?, 0, 0)`,
      )
      .run('retry-again', payload, 'retry-again');
    const columns = selectRows(current, 'PRAGMA table_info(tasks)') as { name: string }[];
    expect(columns.map((column) => column.name)).not.toContain('retry_of_task_id');
    expect(columns.map((column) => column.name)).not.toContain('retry_root_task_id');
    expect(columns.map((column) => column.name)).not.toContain('max_attempts');
    expect(selectRows(current, 'SELECT source_id, source_run_id FROM tasks ORDER BY id')).toEqual(
      Array.from({ length: 3 }, () => ({
        source_id: 'source',
        source_run_id: 'run',
      })),
    );
  });

  it('initializes the compact final schema with constraints, WAL and foreign keys', async () => {
    const handle = await openTestDatabase();
    // 业务基础表由 SQLite doctor 集成用例核验，这里补充其余必需对象和退役结构。
    const names = handle.client
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view')")
      .pluck()
      .all();
    expect(names).toEqual(
      expect.arrayContaining([
        'source_channels',
        'source_job_details',
        'job_observations',
        'application_settings',
        'sync_seen_jobs',
      ]),
    );
    expect(
      selectRows(
        handle,
        `SELECT name FROM sqlite_master WHERE name IN (
        'project_dossiers','experience_research_requests','schedules','job_revisions',
        'job_enrichments','match_rulesets','match_results','match_advices','file_artifacts',
        'raw_job_records','job_status_events','resume_documents','experience_documents',
        'agent_tool_calls','sync_item_failures','operation_audit_events'
      ) OR name LIKE 'jobs_fts%' OR (type='trigger' AND (name LIKE 'jobs_a%' OR name LIKE 'jobs_d%'))`,
      ),
    ).toEqual([]);
    expect(path.resolve(handle.dataRoot)).not.toBe(path.resolve('var'));
    expect(path.dirname(handle.databasePath)).toBe(path.resolve(handle.dataRoot));

    expect(handle.client.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(handle.client.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(handle.client.pragma('busy_timeout', { simple: true })).toBe(2_500);
    await expect(access(handle.databasePath)).resolves.toBeUndefined();

    const insertMaterialFile = handle.client.prepare(
      `INSERT INTO files
       (id, kind, name, state, revision, properties_json, created_at, updated_at)
       VALUES (?, 'project_material', 'architecture.md', 'pending', 0, ?, 1, 1)`,
    );
    const logicalIdentity = JSON.stringify({
      dossierId: '018f0000-0000-7000-8000-000000000080',
      fileName: 'architecture.md',
    });
    insertMaterialFile.run('018f0000-0000-7000-8000-000000000081', logicalIdentity);
    expect(() =>
      insertMaterialFile.run('018f0000-0000-7000-8000-000000000082', logicalIdentity),
    ).toThrow(/unique/iu);
  });

  it('保留四个平台的连接记录，并允许第五个平台初始化第一代连接', async () => {
    const legacy = await openBefore(68);
    legacy.client.exec(`
      INSERT INTO platform_connections (provider_key,generation,status,updated_at) VALUES
        ('boss',7,'available',123), ('zhilian',4,'access_blocked',241),
        ('51job',2,'disconnected',310), ('liepin',9,'rate_limited',425)
    `);
    const readConnections = 'SELECT * FROM platform_connections ORDER BY provider_key';
    const before = legacy.client.prepare(readConnections).all();
    const upgraded = upgrade(legacy);
    expect(upgraded.client.prepare(readConnections).all()).toEqual(before);
    const initialize = upgraded.client.prepare(
      "INSERT INTO platform_connections (provider_key,generation,status,updated_at) VALUES (?,1,'disconnected',500)",
    );
    initialize.run('example');
    expect(
      selectRow(upgraded, "SELECT * FROM platform_connections WHERE provider_key='example'"),
    ).toEqual({ provider_key: 'example', generation: 1, status: 'disconnected', updated_at: 500 });
    expect(() => initialize.run('bad/key')).toThrow(/CHECK constraint/iu);
    expect(upgraded.client.pragma('foreign_key_check')).toEqual([]);
  });

  it('destructively resets legacy cleanup schedule payloads to current defaults', async () => {
    const legacy = await openBefore(24);
    legacy.client
      .prepare(
        `INSERT INTO schedules
         (id, schedule_key, task_type, payload_json, cron_expression, timezone, enabled,
          next_run_at, last_enqueued_at, created_at, updated_at)
         VALUES (?, 'maintenance.cleanup:weekly', 'maintenance.cleanup', ?, '0 4 * * 0',
                 'Asia/Shanghai', 1, 1, NULL, 1, 1)`,
      )
      .run(
        '018f0000-0000-7000-8000-000000000401',
        JSON.stringify({ rawRecordsDays: 7, observationsDays: 8, failedAgentRunsDays: 9 }),
      );
    const upgraded = upgrade(legacy);
    const payload = scalar(
      upgraded,
      `SELECT payload_json FROM ${periodicConfigProjection} WHERE schedule_key = 'maintenance.cleanup:weekly'`,
    ) as string;
    expect(JSON.parse(payload)).toEqual({
      sourceDetailsDays: 30,
      observationsDays: 90,
      failedAgentRunsDays: 30,
    });
  });

  it('destructively projects legacy sync run statistics to the current shape', async () => {
    const legacy = await openBefore(25);
    legacy.client.exec(`
      INSERT INTO companies
        (id, slug, name, aliases_json, enabled, created_at, updated_at)
      VALUES ('stats-company', 'stats-company', 'Stats Company', '[]', 1, 1, 1);
      INSERT INTO source_channels
        (id, company_id, channel, slug, enabled, created_at, updated_at)
      VALUES ('stats-channel', 'stats-company', 'social', 'stats-company-social', 1, 1, 1);
      INSERT INTO job_sources
        (id, company_id, channel_id, slug, adapter_key, base_url, config_json,
         sync_policy_version, sync_policy_json, enabled, support_status, health_status,
         consecutive_failures, created_at, updated_at)
      VALUES ('stats-source', 'stats-company', 'stats-channel', 'stats-source', 'stats.source',
              'https://example.com', '{}', 'v1', '{}', 1, 'supported', 'healthy', 0, 1, 1);
      INSERT INTO sync_runs
        (id, source_id, trigger, status, coverage, adapter_version, normalizer_version,
         sync_policy_version, source_config_hash, stats_json, started_at)
      VALUES ('stats-run', 'stats-source', 'manual', 'running', 'unknown', 'v1', 'v1',
              'v1', '${'0'.repeat(64)}', '{}', 1),
             ('stats-run-legacy', 'stats-source', 'manual', 'succeeded', 'complete', 'v1', 'v1',
              'v1', '${'1'.repeat(64)}',
              '{"discovered":3,"created":1,"unchanged":2,"rawStored":3}', 2);
    `);
    const upgraded = upgrade(legacy);
    const payload = scalar(
      upgraded,
      "SELECT json_extract(public_state,'$.scans.stats-source.stats') FROM tasks WHERE id='stats-run'",
    ) as string;
    expect(JSON.parse(payload)).toEqual({
      discovered: 0,
      created: 0,
      revised: 0,
      unchanged: 0,
      filtered: 0,
      isolated: 0,
      restored: 0,
      staled: 0,
      closed: 0,
    });
    const legacyPayload = scalar(
      upgraded,
      "SELECT json_extract(public_state,'$.scans.stats-source.stats') FROM tasks WHERE id='stats-run-legacy'",
    ) as string;
    expect(JSON.parse(legacyPayload)).toEqual({
      discovered: 3,
      created: 1,
      revised: 0,
      unchanged: 2,
      filtered: 0,
      isolated: 0,
      restored: 0,
      staled: 0,
      closed: 0,
    });
  });

  it('retains the latest five profile versions and removes obsolete match derivations', async () => {
    const legacy = await openBefore(27);
    legacy.client.exec(`
      INSERT INTO candidate_profiles (id, name, created_at, updated_at)
      VALUES ('retention-profile', 'Candidate', 1, 7);
      INSERT INTO profile_versions
        (id, profile_id, version_no, extracted_json, effective_json, locked_paths_json,
         content_hash, is_current, created_at)
      VALUES
        ('retention-version-1', 'retention-profile', 1, '{}', '{}', '[]', 'hash-1', 0, 1),
        ('retention-version-2', 'retention-profile', 2, '{}', '{}', '[]', 'hash-2', 0, 2),
        ('retention-version-3', 'retention-profile', 3, '{}', '{}', '[]', 'hash-3', 0, 3),
        ('retention-version-4', 'retention-profile', 4, '{}', '{}', '[]', 'hash-4', 0, 4),
        ('retention-version-5', 'retention-profile', 5, '{}', '{}', '[]', 'hash-5', 0, 5),
        ('retention-version-6', 'retention-profile', 6, '{}', '{}', '[]', 'hash-6', 0, 6),
        ('retention-version-7', 'retention-profile', 7, '{}', '{}', '[]', 'hash-7', 1, 7);
      INSERT INTO companies
        (id, slug, name, aliases_json, enabled, created_at, updated_at)
      VALUES ('retention-company', 'retention-company', 'Company', '[]', 1, 1, 1);
      INSERT INTO source_channels
        (id, company_id, channel, slug, enabled, created_at, updated_at)
      VALUES ('retention-channel', 'retention-company', 'social', 'retention-channel', 1, 1, 1);
      INSERT INTO job_sources
        (id, company_id, channel_id, slug, adapter_key, coverage_role, base_url, config_json,
         sync_policy_version, sync_policy_json, enabled, support_status, health_status,
         consecutive_failures, created_at, updated_at)
      VALUES ('retention-source', 'retention-company', 'retention-channel', 'retention-source',
              'retention.source', 'required', 'https://example.com', '{}', 'v1', '{}', 1,
              'supported', 'healthy', 0, 1, 1);
      INSERT INTO jobs
        (id, company_id, source_id, external_job_id, title, locations_json, description,
         detail_url, apply_url, status, missing_count, content_hash, first_seen_at, last_seen_at,
         created_at, updated_at)
      VALUES ('retention-job', 'retention-company', 'retention-source', 'job', 'Engineer', '[]',
              'Build systems', 'https://example.com/job', 'https://example.com/job', 'active', 0,
              'job-hash', 1, 1, 1, 1);
      INSERT INTO job_revisions
        (id, job_id, revision_no, content_hash, normalizer_version, source_payload_hash,
         source_url, snapshot_json, change_set_json, created_at)
      VALUES ('retention-revision', 'retention-job', 1, 'revision-hash', 'v1',
              '${'a'.repeat(64)}', 'https://example.com/job', '{}', '[]', 1);
      INSERT INTO match_rulesets
        (id, version, definition_json, definition_hash, active, created_at)
      VALUES ('retention-ruleset', 'retention-v1', '{}', 'retention-rules-hash', 1, 1);
      INSERT INTO match_results
        (id, profile_version_id, job_revision_id, ruleset_id, filter_status, total_score,
         components_json, risks_json, input_hash, created_at)
      VALUES ('retention-match', 'retention-version-1', 'retention-revision',
              'retention-ruleset', 'eligible', 80, '[]', '[]', 'retention-input-hash', 1);
    `);
    const upgraded = upgrade(legacy);
    expect(
      upgraded.client
        .prepare(
          `SELECT version_no FROM profile_versions
           WHERE profile_id = 'retention-profile' ORDER BY version_no DESC`,
        )
        .pluck()
        .all(),
    ).toEqual([7, 6, 5, 4, 3]);
    expect(scalar(upgraded, "SELECT count(*) FROM job_metadata WHERE id = 'retention-match'")).toBe(
      0,
    );
  });

  it('migrates existing sync work to one active recruitment channel', async () => {
    const handle = await openBefore(54);
    const companyId = '018f0000-0000-7000-8000-000000000901';
    const internChannelId = '018f0000-0000-7000-8200-000000010901';
    const socialChannelId = '018f0000-0000-7000-8200-000000010903';
    const internSourceId = '018f0000-0000-7000-8000-000000000901';
    const socialSourceId = '018f0000-0000-7000-8000-000000000903';
    handle.client
      .prepare(
        `INSERT INTO companies
         (id, slug, name, aliases_json, enabled, created_at, updated_at)
         VALUES (?, 'single-channel-fixture', 'Single channel fixture', '[]', 1, 1, 1)`,
      )
      .run(companyId);
    const insertChannel = handle.client.prepare(
      `INSERT INTO source_channels
       (id, company_id, channel, slug, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, 1, 1)`,
    );
    const insertSource = handle.client.prepare(
      `INSERT INTO job_sources
       (id, company_id, channel_id, slug, adapter_key, coverage_role, base_url,
        config_json, sync_policy_version, sync_policy_json, enabled,
        support_status, health_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'required', 'https://example.com', '{}', 'v1', '{}', 1,
               'supported', 'unknown', 1, 1)`,
    );
    const insertSchedule = handle.client.prepare(
      `INSERT INTO schedules
       (id, schedule_key, task_type, payload_json, cron_expression, timezone, enabled,
        next_run_at, created_at, updated_at)
       VALUES (?, ?, 'source.sync', ?, '0 9 * * *', 'Asia/Shanghai', 1, 1, 1, 1)`,
    );
    const insertTask = handle.client.prepare(
      `INSERT INTO tasks
       (id, task_type, payload_json, status, idempotency_key, max_attempts,
        available_at, created_at)
       VALUES (?, 'source.sync', ?, 'pending', ?, 3, 1, 1)`,
    );
    for (const [type, channelId, sourceId] of [
      ['intern', internChannelId, internSourceId],
      ['social', socialChannelId, socialSourceId],
    ] as const) {
      const slug = 'single-channel-fixture-' + type;
      insertChannel.run(channelId, companyId, type, slug);
      insertSource.run(sourceId, companyId, channelId, slug, 'fixture.' + type);
      insertSchedule.run(
        'schedule-' + type,
        'source.sync:' + sourceId,
        JSON.stringify({ sourceId, trigger: 'schedule' }),
      );
      insertTask.run(
        'task-' + type,
        JSON.stringify({ sourceId, trigger: 'manual' }),
        'task-' + type,
      );
    }
    const migration = await readFile(
      new URL('../migrations/legacy/0016_single_active_source_channel.sql', import.meta.url),
      'utf8',
    );
    handle.client
      .prepare("DELETE FROM application_settings WHERE key = 'sources.activeChannel'")
      .run();
    handle.client.exec(migration);

    expect(
      scalar(
        handle,
        "SELECT value_json FROM application_settings WHERE key = 'sources.activeChannel'",
      ),
    ).toBe('{"channel":"intern"}');
    expect(
      selectRows(
        handle,
        `SELECT channel, enabled FROM source_channels
           WHERE company_id = ? ORDER BY channel`,
        companyId,
      ),
    ).toEqual([
      { channel: 'intern', enabled: 1 },
      { channel: 'social', enabled: 0 },
    ]);
    expect(selectRows(handle, 'SELECT id, enabled FROM schedules ORDER BY id')).toEqual([
      { id: 'schedule-intern', enabled: 1 },
      { id: 'schedule-social', enabled: 0 },
    ]);
    expect(selectRows(handle, 'SELECT id, status FROM tasks ORDER BY id')).toEqual([
      { id: 'task-intern', status: 'pending' },
      { id: 'task-social', status: 'cancelled' },
    ]);
  });

  it('upgrades the minimal previous-schema fixture without losing its data', async () => {
    const dataRoot = await createTemporaryDataRoot('jobhunter-db-upgrade-');
    dataRoots.push(dataRoot);
    const databasePath = path.join(dataRoot.path, 'jobhunter.sqlite');
    const previous = new Database(databasePath);
    try {
      previous.exec(await readFile(new URL('./fixtures/schema-v0.sql', import.meta.url), 'utf8'));
    } finally {
      previous.close();
    }

    const upgraded = openSqliteDatabase({ dataRoot: dataRoot.path });
    handles.push(upgraded);
    expect(scalar(upgraded, "SELECT value FROM legacy_metadata WHERE key = 'fixture'")).toBe(
      'preserved',
    );
    expect(scalar(upgraded, "SELECT count(*) FROM sqlite_master WHERE name = 'jobs'")).toBe(1);
  });

  it('converges an existing 0018 database without losing business files or job provenance', async () => {
    const legacy = await openBefore(19);
    legacy.client.exec(`
      INSERT INTO file_artifacts
        (id, kind, relative_path, media_type, sha256, byte_size, created_at)
      VALUES
        ('resume-artifact', 'resume', 'artifacts/resume', 'text/plain', '${'a'.repeat(64)}', 6, 1),
        ('experience-artifact', 'export', 'artifacts/experience', 'text/plain', '${'b'.repeat(64)}', 10, 2);
      INSERT INTO resume_documents
        (id, artifact_id, content_hash, media_type, extracted_text, parse_status,
         parser_version, created_at)
      VALUES ('resume-file', 'resume-artifact', '${'a'.repeat(64)}', 'text/plain',
              'resume', 'parsed', 'text@1', 1);
      INSERT INTO candidate_profiles (id, name, created_at, updated_at)
      VALUES ('profile', 'Candidate', 1, 1);
      INSERT INTO profile_versions
        (id, profile_id, version_no, resume_document_id, extracted_json, effective_json,
         locked_paths_json, content_hash, is_current, created_at)
      VALUES ('profile-version', 'profile', 1, 'resume-file', '{}', '{}', '[]',
              '${'c'.repeat(64)}', 1, 1);
      INSERT INTO experience_documents
        (id, artifact_id, content_hash, file_name, media_type, source_mode, extracted_text,
         normalized_text, parser_version, template_version, status, warnings_json, revision,
         created_at, updated_at)
      VALUES ('experience-file', 'experience-artifact', '${'b'.repeat(64)}', 'experience.txt',
              'text/plain', 'upload', 'question answer', 'question answer', 'experience@1',
              'personal-experience@v1', 'accepted', '[]', 1, 2, 3);
      INSERT INTO interview_experiences
        (id, document_id, sequence_no, company, role, tags_json)
      VALUES ('experience', 'experience-file', 1, 'Example', 'Engineer', '[]');
      INSERT INTO interview_question_entries
        (id, experience_id, sequence_no, question, answer)
      VALUES ('question', 'experience', 1, 'Why?', 'Because.');

      INSERT INTO companies
        (id, slug, name, aliases_json, enabled, created_at, updated_at)
      VALUES ('company', 'upgrade-company', 'Upgrade Company', '[]', 1, 1, 1);
      INSERT INTO source_channels
        (id, company_id, channel, slug, enabled, created_at, updated_at)
      VALUES ('channel', 'company', 'social', 'upgrade-company-social', 1, 1, 1);
      INSERT INTO job_sources
        (id, company_id, channel_id, slug, adapter_key, coverage_role, recruitment_type,
         base_url, config_json, sync_policy_version, sync_policy_json, enabled, support_status,
         health_status, consecutive_failures, created_at, updated_at)
      VALUES ('source', 'company', 'channel', 'upgrade-source', 'upgrade.source', 'required',
              'social', 'https://example.com', '{}', 'v1', '{}', 1, 'supported', 'healthy',
              0, 1, 1);
      INSERT INTO sync_runs
        (id, source_id, trigger, status, coverage, adapter_version, normalizer_version,
         sync_policy_version, source_config_hash, stats_json, started_at, finished_at)
      VALUES ('sync', 'source', 'manual', 'succeeded', 'complete', '1', '1', 'v1',
              '${'d'.repeat(64)}', '{}', 1, 2);
      INSERT INTO raw_job_records
        (id, source_id, first_sync_run_id, external_job_id, identity_key, source_url,
         content_hash, payload_json, captured_at)
      VALUES ('raw', 'source', 'sync', 'external-job', 'external-job',
              'https://example.com/jobs/external-job', '${'e'.repeat(64)}', '{"private":true}', 1);
      INSERT INTO jobs
        (id, company_id, source_id, external_job_id, title, locations_json, description,
         detail_url, apply_url, status, missing_count, content_hash, first_seen_at, last_seen_at,
         created_at, updated_at)
      VALUES ('job', 'company', 'source', 'external-job', 'Engineer', '[]', 'Build systems',
              'https://example.com/jobs/external-job', 'https://example.com/jobs/external-job',
              'active', 0, '${'f'.repeat(64)}', 1, 1, 1, 1);
      INSERT INTO job_revisions
        (id, job_id, revision_no, content_hash, normalizer_version, snapshot_json,
         change_set_json, raw_record_id, created_at)
      VALUES ('revision', 'job', 1, '${'f'.repeat(64)}', '1', '{}', '[]', 'raw', 1);
      INSERT INTO job_observations (job_id, sync_run_id, raw_record_id, observed_at)
      VALUES ('job', 'sync', 'raw', 1);
      INSERT INTO job_status_events
        (id, job_id, sync_run_id, from_status, to_status, reason_code, evidence_json, created_at)
      VALUES ('status-event', 'job', 'sync', NULL, 'active', 'discovered',
              '{"rawRecordId":"raw","kept":true}', 1);
    `);
    const upgraded = upgrade(legacy);
    expect(selectRows(upgraded, 'SELECT id, kind, state FROM files ORDER BY id')).toEqual([
      { id: 'experience-file', kind: 'interview_experience', state: 'accepted' },
      { id: 'resume-file', kind: 'resume', state: 'parsed' },
    ]);
    expect(
      selectRows(
        upgraded,
        `SELECT file_id, entity_id, parser_version, parse_status
           FROM file_entity_mappings ORDER BY file_id`,
      ),
    ).toEqual([
      {
        file_id: 'experience-file',
        entity_id: 'experience-artifact',
        parser_version: 'experience@1',
        parse_status: 'parsed',
      },
      {
        file_id: 'resume-file',
        entity_id: 'resume-artifact',
        parser_version: 'text@1',
        parse_status: 'parsed',
      },
    ]);
    expect(
      scalar(
        upgraded,
        'SELECT resume_file_id FROM profile_versions WHERE id = ?',
        'profile-version',
      ),
    ).toBe('resume-file');
    expect(
      selectRow(
        upgraded,
        `SELECT file_id, source_type, review_status, research_task_id, verification_status
           FROM interview_experiences WHERE id = ?`,
        'experience',
      ),
    ).toEqual({
      file_id: 'experience-file',
      source_type: 'personal',
      review_status: 'accepted',
      research_task_id: null,
      verification_status: 'not_applicable',
    });
    expect(
      selectRow(
        upgraded,
        `SELECT answer, answer_excerpt, topics_json, question_fingerprint
           FROM interview_question_entries WHERE id = ?`,
        'question',
      ),
    ).toEqual({
      answer: 'Because.',
      answer_excerpt: null,
      topics_json: '[]',
      question_fingerprint: null,
    });
    expect(
      (
        selectRows(upgraded, "PRAGMA table_info('interview_question_entries')") as {
          readonly name: string;
        }[]
      ).some((column) => column.name === 'evidence_excerpt'),
    ).toBe(false);
    expect(
      selectRow(
        upgraded,
        `SELECT source_payload_hash, source_url FROM jobs WHERE content_id = 'revision'`,
      ),
    ).toEqual({
      source_payload_hash: 'e'.repeat(64),
      source_url: 'https://example.com/jobs/external-job',
    });
    expect(scalar(upgraded, 'SELECT job_id FROM job_observations WHERE job_id = ?', 'job')).toBe(
      'job',
    );
    const eventPayload = scalar(
      upgraded,
      "SELECT payload_json FROM events WHERE event_type = 'job.status.changed'",
    ) as string;
    expect(JSON.parse(eventPayload)).toMatchObject({ evidence: { kept: true } });
    expect(eventPayload).not.toContain('rawRecordId');
    expect(
      scalar(
        upgraded,
        `SELECT count(*) FROM sqlite_master
           WHERE name IN ('raw_job_records', 'file_artifacts', 'resume_documents',
                          'experience_documents', 'jobs_fts')`,
      ),
    ).toBe(0);
    expect(upgraded.client.pragma('foreign_key_check')).toEqual([]);
  });

  it('uses the logical channel as the only recruitment classification', async () => {
    const handle = await openTestDatabase();
    const columns = handle.client.pragma('table_info(job_sources)') as { name: string }[];
    expect(columns.map((column) => column.name)).not.toContain('recruitment_type');
    handle.client.exec(`
      INSERT INTO companies
        (id, slug, name, aliases_json, enabled, created_at, updated_at)
      VALUES ('classification-company', 'classification-company', 'Classification', '[]', 1, 1, 1);
      INSERT INTO source_channels
        (id, company_id, channel, slug, enabled, created_at, updated_at)
      VALUES ('classification-channel', 'classification-company', 'intern',
              'classification-company-intern', 1, 1, 1);
      INSERT INTO job_sources
        (id, company_id, channel_id, slug, adapter_key, base_url, config_json,
         sync_policy_version, sync_policy_json, enabled, support_status, health_status,
         consecutive_failures, created_at, updated_at)
      VALUES ('classification-source', 'classification-company', 'classification-channel',
              'classification-source', 'classification.source', 'https://example.com', '{}',
              'v1', '{}', 1, 'supported', 'unknown', 0, 1, 1);
    `);
    expect(
      scalar(
        handle,
        `SELECT channel.channel
           FROM job_sources source
           JOIN source_channels channel ON channel.id = source.channel_id
           WHERE source.id = 'classification-source'`,
      ),
    ).toBe('intern');
  });

  it('adds logical channels without rewriting physical source history', async () => {
    const database = new Database(':memory:');
    try {
      database.pragma('foreign_keys = ON');
      database.exec(`
        CREATE TABLE companies (
          id text PRIMARY KEY, slug text NOT NULL UNIQUE, name text NOT NULL, enabled integer NOT NULL
        );
        CREATE TABLE job_sources (
          id text PRIMARY KEY, company_id text NOT NULL REFERENCES companies(id),
          slug text NOT NULL UNIQUE, adapter_key text NOT NULL, recruitment_type text NOT NULL,
          base_url text NOT NULL, support_status text NOT NULL, support_note text
        );
        CREATE TABLE sync_runs (
          id text PRIMARY KEY, source_id text NOT NULL REFERENCES job_sources(id)
        );
        CREATE TABLE jobs (
          id text PRIMARY KEY, source_id text NOT NULL REFERENCES job_sources(id)
        );
        CREATE TABLE tasks (id text PRIMARY KEY, payload_json text NOT NULL);
        INSERT INTO companies VALUES (
          '018f0000-0000-7000-8000-000000000101', 'tencent', '腾讯', 1
        );
        INSERT INTO job_sources VALUES (
          '018f0000-0000-7000-8000-000000000201',
          '018f0000-0000-7000-8000-000000000101',
          'tencent-social', 'tencent.social', 'social',
          'https://careers.tencent.com', 'supported', NULL
        );
        INSERT INTO sync_runs VALUES ('run-1', '018f0000-0000-7000-8000-000000000201');
        INSERT INTO jobs VALUES ('job-1', '018f0000-0000-7000-8000-000000000201');
        INSERT INTO tasks VALUES (
          'task-1', '{"sourceId":"018f0000-0000-7000-8000-000000000201"}'
        );
      `);
      const migration = await readFile(
        new URL('../migrations/legacy/0015_logical_source_channels.sql', import.meta.url),
        'utf8',
      );
      database.exec(migration);

      expect(
        database.prepare('SELECT id, channel_id, coverage_role FROM job_sources').get(),
      ).toEqual({
        id: '018f0000-0000-7000-8000-000000000201',
        channel_id: '018f0000-0000-7000-8200-000000010103',
        coverage_role: 'required',
      });
      expect(database.prepare('SELECT source_id FROM sync_runs').pluck().get()).toBe(
        '018f0000-0000-7000-8000-000000000201',
      );
      expect(database.prepare('SELECT source_id FROM jobs').pluck().get()).toBe(
        '018f0000-0000-7000-8000-000000000201',
      );
      expect(database.prepare('SELECT payload_json FROM tasks').pluck().get()).toBe(
        '{"sourceId":"018f0000-0000-7000-8000-000000000201"}',
      );
      expect(database.pragma('foreign_key_check')).toEqual([]);
      expect(() =>
        database
          .prepare(
            `INSERT INTO job_sources
             (id, company_id, channel_id, slug, adapter_key, recruitment_type,
              base_url, support_status)
             VALUES ('invalid', '018f0000-0000-7000-8000-000000000101', NULL,
                     'invalid', 'invalid', 'social', 'https://example.com', 'blocked')`,
          )
          .run(),
      ).toThrow();
    } finally {
      database.close();
    }
  });

  it('rolls back a failed transaction without partial rows', async () => {
    const handle = await openTestDatabase();
    const transaction = handle.client.transaction(() => {
      handle.client
        .prepare(
          `INSERT INTO companies
           (id, slug, name, aliases_json, enabled, created_at, updated_at)
           VALUES ('018f0000-0000-7000-8000-000000000001', 'rollback', 'Rollback', '[]', 1, 1, 1)`,
        )
        .run();
      handle.client.prepare('INSERT INTO companies (id) VALUES (?)').run('invalid-row');
    });

    expect(transaction).toThrow();
    expect(scalar(handle, "SELECT count(*) FROM companies WHERE slug = 'rollback'")).toBe(0);
  });

  it('applies busy_timeout when a second writer is blocked', async () => {
    const first = await openTestDatabase();
    const second = openSqliteDatabase({ dataRoot: first.dataRoot, busyTimeoutMs: 100 });
    handles.push(second);
    first.client.exec('BEGIN IMMEDIATE');
    const started = performance.now();
    try {
      expect(() => {
        second.client
          .prepare(
            `INSERT INTO companies
             (id, slug, name, aliases_json, enabled, created_at, updated_at)
             VALUES ('018f0000-0000-7000-8000-000000000070', 'busy', 'Busy', '[]', 1, 1, 1)`,
          )
          .run();
      }).toThrow(/locked|busy/i);
      expect(performance.now() - started).toBeGreaterThanOrEqual(75);
    } finally {
      first.client.exec('ROLLBACK');
    }
  });
});

it('removes legacy advice references and resume emphasis while retaining text and valid hashes', async () => {
  const db = new Database(':memory:');
  try {
    db.exec(
      'CREATE TABLE match_advices (result_json TEXT, content_hash TEXT); CREATE TABLE agent_runs (agent_key TEXT, output_json TEXT, output_hash TEXT);',
    );
    db.function('migration_json_hash', (value: string) =>
      contentHash(JSON.parse(value) as unknown),
    );
    db.function('migration_regexp_replace', (value: string, pattern: string, replacement: string) =>
      value.replace(new RegExp(pattern, 'gi'), replacement).trim(),
    );
    const old = JSON.stringify({
      highlights: [
        { text: '项目匹配（ref-1）', references: [{ kind: 'evidence', value: '旧证据' }] },
      ],
      gaps: [{ text: '补充 SQL [ref-2, ref-3]', references: ['ref-2'] }],
      uncertainties: [],
      resumeEmphasis: ['删除'],
      preparation: ['准备案例 ref-1'],
    });
    db.prepare('INSERT INTO match_advices VALUES (?, ?)').run(old, 'old-hash');
    db.prepare('INSERT INTO agent_runs VALUES (?, ?, ?)').run('job-advice', old, 'old-hash');
    db.prepare('INSERT INTO agent_runs VALUES (?, ?, ?)').run('other', old, 'untouched');
    const sql = await readFile(
      new URL('../migrations/legacy/0047_remove_advice_references.sql', import.meta.url),
      'utf8',
    );
    db.exec(sql);
    const expected = {
      highlights: [{ text: '项目匹配' }],
      gaps: [{ text: '补充 SQL' }],
      uncertainties: [],
      preparation: ['准备案例'],
    };
    const advice = db.prepare('SELECT * FROM match_advices').get() as {
      result_json: string;
      content_hash: string;
    };
    const run = db
      .prepare("SELECT output_json,output_hash FROM agent_runs WHERE agent_key='job-advice'")
      .get() as { output_json: string; output_hash: string };
    expect(JSON.parse(advice.result_json)).toEqual(expected);
    expect(JSON.parse(run.output_json)).toEqual(expected);
    const expectedHash = contentHash(expected);
    expect([advice.content_hash, run.output_hash]).toEqual([expectedHash, expectedHash]);
    expect(db.prepare("SELECT output_hash FROM agent_runs WHERE agent_key='other'").get()).toEqual({
      output_hash: 'untouched',
    });
    db.exec(sql);
    expect(db.prepare('SELECT * FROM match_advices').get()).toEqual(advice);
  } finally {
    db.close();
  }
});
