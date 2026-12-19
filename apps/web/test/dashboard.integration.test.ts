import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { describe, expect, it } from 'vitest';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { createDashboardReadModel } from '../src/server/dashboard/runtime.js';
import { SqliteWebDiagnosticsRepository } from '@jobhunter/recruitment/persistence/web-diagnostics-repository';
import { taskDayBounds } from '../src/server/task-time-range.js';

describe('SQLite dashboard read model', () => {
  it('returns one consistent, read-only operational snapshot', async () => {
    const root = await createTemporaryDataRoot('jobhunter-dashboard-');
    const handle = openSqliteDatabase({ dataRoot: root.path });
    try {
      handle.client
        .prepare(
          `INSERT INTO companies
           (id, slug, name, aliases_json, enabled, created_at, updated_at)
           VALUES ('company-1', 'example', '示例公司', '[]', 1, 1, 1)`,
        )
        .run();
      handle.client
        .prepare(
          `INSERT INTO source_channels
           (id, company_id, channel, slug, enabled, created_at, updated_at)
           VALUES ('channel-1', 'company-1', 'social', 'example-social', 1, 1, 1)`,
        )
        .run();
      handle.client
        .prepare(
          `INSERT INTO job_sources
           (id, company_id, channel_id, slug, adapter_key, base_url, config_json,
            sync_policy_version, sync_policy_json, enabled, support_status, health_status,
            consecutive_failures, created_at, updated_at)
           VALUES ('source-1', 'company-1', 'channel-1', 'example-social', 'example.social',
            'https://jobs.example.com', '{}', 'v1', '{}', 1, 'supported', 'healthy', 0, 1, 1)`,
        )
        .run();
      handle.client
        .prepare(
          `WITH scan_input (id, source_id, trigger, status, coverage, stats_json, started_at, finished_at) AS (VALUES ('sync-1', 'source-1', 'manual', 'succeeded', 'complete', '{}', 1000, 2000))
INSERT INTO tasks(id,task_type,private_state,public_state,status,idempotency_key,attempt_count,available_at,created_at,started_at,finished_at)
 SELECT id,'source.sync',json_object('sourceId',source_id,'trigger',trigger),json_object('scans',json_object(source_id,json_object('status',status,'coverage',coverage,'stats',json(stats_json)))),CASE WHEN status='partial' THEN 'succeeded' ELSE status END,'fixture:'||id,1,started_at,started_at,started_at,finished_at FROM scan_input`,
        )
        .run();
      handle.client
        .prepare(
          `INSERT INTO jobs
           (id, company_id, source_id, external_job_id, title, locations_json, description,
            detail_url, apply_url, status, missing_count, content_hash, first_seen_at,
            last_seen_at, created_at, updated_at)
           VALUES ('job-1', 'company-1', 'source-1', 'external-1', 'Agent 工程师', '[]',
            '职责描述', 'https://jobs.example.com/1', 'https://jobs.example.com/1/apply',
            'active', 0, 'job-hash', 1, 1, 1, 1)`,
        )
        .run();
      handle.client
        .prepare(
          `INSERT INTO tasks
           (id, task_type, private_state, status, priority, idempotency_key, attempt_count,
            available_at, created_at, parent_task_id)
           VALUES ('task-1', 'source.sync', '{}', 'pending', 0, 'pending-1', 0, 1, 1, NULL),
                  ('task-2', 'source.sync', '{}', 'failed', 0, 'failed-1', 3, 1, 1, NULL),
                  ('task-3', 'source.job-detail', '{}', 'pending', 0, 'child-1', 0, 1, 1, 'task-1'),
                  ('task-4', 'source.job-detail', '{}', 'failed', 0, 'child-2', 3, 1, 1, 'task-2')`,
        )
        .run();

      expect(createDashboardReadModel(handle.client).snapshot()).toEqual({
        hasProfile: false,
        activeJobs: 1,
        currentMatches: 0,
        sources: { healthy: 1, total: 1 },
        tasks: { pending: 1, failed: 1, attentionToday: 0 },
        latestSync: {
          sourceName: '示例公司',
          status: 'succeeded',
          finishedAt: new Date(2000).toISOString(),
        },
        nextAction: {
          type: 'create_profile',
          message: '建立简历画像是第一步',
          href: '/profile',
        },
        highlightJobs: [],
      });
      // 1、更新后只保留当前内容；无内容、过期和关闭职位不误入精选。
      const now = Date.now();
      handle.client
        .prepare('UPDATE jobs SET first_seen_at=?, updated_at=? WHERE id=?')
        .run(now, now, 'job-1');
      const updateJobContent = handle.client.prepare(
        `UPDATE jobs SET content_id=?,content_hash=?,source_payload_hash=?,source_url='https://jobs.example.com/1'  WHERE jobs.id='job-1'`,
      );
      updateJobContent.run('revision-1', 'hash-1', 'a'.repeat(64));
      updateJobContent.run('revision-2', 'hash-2', 'b'.repeat(64));
      expect(createDashboardReadModel(handle.client).snapshot().highlightJobs).toMatchObject([
        { id: 'job-1', title: 'Agent 工程师', score: null, isNew: true },
      ]);
      expect(createDashboardReadModel(handle.client).snapshot().highlightJobs).toHaveLength(1);
      expect(handle.client.prepare(`SELECT count(*) FROM jobs`).pluck().get()).toBe(1);
      // 2、当前内容被排除时不显示，旧内容结果清理由同步集成测试覆盖。
      handle.client.exec(`INSERT INTO candidate_profiles VALUES('profile-1','test',1,1);
        WITH profile_input (id, profile_id, version_no, profile_json, content_hash, is_current, created_at) AS (VALUES ('profile-version-1', 'profile-1', 1, '{}', 'profile-hash', 1, 1))
INSERT INTO profile_versions (id,profile_id,version_no,content_hash,is_current,created_at,matching_constraints_json,basic_info_json,target_roles_json,intended_roles_json,preferences_json,education_json,work_experience_json,projects_json,works_json,competitions_json,certificates_json,languages_json,professional_skills,self_evaluation,skills_json,domains_json,years_of_experience,management_experience)
SELECT id,profile_id,version_no,content_hash,is_current,created_at,COALESCE(json_extract(profile_json,'$.matchingConstraints'),'{}'),COALESCE(json_extract(profile_json,'$.basicInfo'),'{}'),COALESCE(json_extract(profile_json,'$.targetRoles'),'[]'),COALESCE(json_extract(profile_json,'$.intendedRoles'),'[]'),COALESCE(json_extract(profile_json,'$.preferences'),'{}'),COALESCE(json_extract(profile_json,'$.education'),'[]'),COALESCE(json_extract(profile_json,'$.workExperience'),'[]'),COALESCE(json_extract(profile_json,'$.projects'),'[]'),COALESCE(json_extract(profile_json,'$.works'),'[]'),COALESCE(json_extract(profile_json,'$.competitions'),'[]'),COALESCE(json_extract(profile_json,'$.certificates'),'[]'),COALESCE(json_extract(profile_json,'$.languages'),'[]'),json_extract(profile_json,'$.professionalSkills'),json_extract(profile_json,'$.selfEvaluation'),COALESCE(json_extract(profile_json,'$.skills'),'[]'),COALESCE(json_extract(profile_json,'$.domains'),'[]'),json_extract(profile_json,'$.yearsOfExperience'),json_extract(profile_json,'$.managementExperience') FROM profile_input;

        INSERT INTO job_metadata(id,job_id,name,value,created_at,updated_at) VALUES ( 'match-2',(SELECT id FROM jobs WHERE content_id='revision-2'),'match_result',json_object('content_id','revision-2','profile_version_id','profile-version-1','enrichment_id',NULL,'rules_hash','fixture','filter_status','eligible','total_score',40,'input_hash','match-hash-2','components',json((SELECT json_group_array(json_object('dimension',json_extract(c.value,'$.dimension'),'score',json_extract(c.value,'$.score'),'max_score',json_extract(c.value,'$.maximumScore'))) FROM json_each('[]') c WHERE json_extract(c.value,'$.dimension')!='model')),'risk_results',json((SELECT json_group_array(json_extract(r.value,'$.ruleId')) FROM json_each('[]') r WHERE json_extract(r.value,'$.status')='fail')),'unknown_rules',json((SELECT json_group_array(json_extract(r.value,'$.ruleId')) FROM json_each('[]') r WHERE json_extract(r.value,'$.status')='unknown')),'model',NULL),2,2 )`);
      expect(createDashboardReadModel(handle.client).snapshot().highlightJobs[0]?.score).toBe(40);
      handle.client.exec(
        `UPDATE job_metadata SET value=json_set(value,'$.filter_status','excluded') WHERE id='match-2'`,
      );
      expect(createDashboardReadModel(handle.client).snapshot().highlightJobs).toEqual([]);
      handle.client.exec(
        `UPDATE job_metadata SET value=json_set(value,'$.filter_status','eligible') WHERE id='match-2'`,
      );
      handle.client.exec("UPDATE jobs SET status='closed' WHERE id='job-1'");
      expect(createDashboardReadModel(handle.client).snapshot().highlightJobs).toEqual([]);

      // 3、较早的已评分职位仍优先于较新的未评分职位；只截断后者不能影响总数。
      handle.client.exec("UPDATE jobs SET status='active' WHERE id='job-1'");
      const insertCandidate = handle.client.prepare(`
        INSERT INTO jobs (id,company_id,source_id,external_job_id,title,description,locations_json,
          detail_url,apply_url,status,missing_count,content_hash,content_id,
          first_seen_at,last_seen_at,created_at,updated_at)
        SELECT @id,company_id,source_id,@id,title,description,locations_json,
          detail_url,apply_url,status,0,content_hash,@revision,@time,@time,@time,@time
        FROM jobs WHERE id='job-1'`);
      for (let index = 2; index <= 8; index++) {
        insertCandidate.run({
          id: `job-${String(index)}`,
          revision: `unscored-${String(index)}`,
          time: now + index,
        });
      }
      const mixed = createDashboardReadModel(handle.client).snapshot();
      expect(mixed.activeJobs).toBe(8);
      expect(mixed.currentMatches).toBe(1);
      expect(mixed.highlightJobs.map((job) => job.id)).toEqual([
        'job-1',
        'job-8',
        'job-7',
        'job-6',
        'job-5',
      ]);
      // 4、行动提示只计近期新增。早期职位即便最近更新并以更高分入选，也不顶替新职位。
      handle.client
        .prepare(`UPDATE jobs SET first_seen_at=1,updated_at=? WHERE id='job-1'`)
        .run(now);
      handle.client.exec(`
        UPDATE tasks SET status='succeeded' WHERE id='task-2';
        UPDATE job_metadata SET value=json_set(value,'$.total_score',99) WHERE id='match-2';
        INSERT INTO job_metadata SELECT 'new-match','job-2',name,
          json_set(value,'$.content_id','unscored-2','$.total_score',85),created_at,updated_at
          FROM job_metadata WHERE id='match-2';
        INSERT INTO job_metadata SELECT 'outdated','job-3',name,
          json_set(value,'$.content_id','old-revision'),created_at,updated_at
          FROM job_metadata WHERE id='match-2';
      `);
      const scored = createDashboardReadModel(handle.client).snapshot();
      expect(scored.currentMatches).toBe(2);
      expect(scored.highlightJobs[0]).toMatchObject({ id: 'job-1', score: 99, isNew: false });
      expect(scored.nextAction).toMatchObject({
        type: 'review_matches',
        count: 1,
        topJob: { id: 'job-2', score: 85 },
      });

      // 当天的失败、任务诊断和来源覆盖警告均按真实记录计数，和任务页联合筛选一致。
      const { since, before } = taskDayBounds(now);
      const insertTask = handle.client.prepare(`INSERT INTO tasks
        (id,task_type,private_state,public_state,status,idempotency_key,available_at,created_at,
         error_summary,parent_task_id)
        VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`);
      for (const [id, type, status, time, error, parent] of [
        ['today-failed', 'maintenance.cleanup', 'failed', since, null, null],
        ['today-child', 'source.job-detail', 'failed', since + 1, null, 'task-1'],
        ['today-warning', 'source.health-check', 'succeeded', since + 1, '检查警告', null],
        ['today-partial', 'source.sync', 'succeeded', since + 1, null, null],
        ['today-complete', 'source.sync', 'succeeded', since + 1, null, null],
        ['today-running', 'source.health-check', 'running', since + 1, '旧诊断', null],
        ['today-cancelled', 'source.health-check', 'cancelled', since + 1, '已取消', null],
        ['yesterday-failed', 'maintenance.cleanup', 'failed', since - 1, null, null],
        ['tomorrow-failed', 'maintenance.cleanup', 'failed', before, null, null],
      ] as const) {
        const sync = type === 'source.sync';
        insertTask.run(
          id,
          type,
          sync ? JSON.stringify({ sourceId: 'source-1', trigger: 'manual' }) : '{}',
          sync
            ? JSON.stringify({
                scans: {
                  'source-1': {
                    status: id === 'today-partial' ? 'partial' : 'succeeded',
                    coverage: id === 'today-partial' ? 'partial' : 'complete',
                    stats: {},
                  },
                },
              })
            : '{}',
          status,
          id,
          time,
          error,
          parent,
        );
      }
      const diagnostics = new SqliteWebDiagnosticsRepository(handle.client);
      const list = diagnostics.listTaskEntries({
        since,
        before,
        statuses: ['failed', 'warning'],
        limit: 20,
        offset: 0,
      });
      expect(list.total).toBe(4);
      expect(list.items.map((item) => item.taskId).sort()).toEqual([
        'today-child',
        'today-failed',
        'today-partial',
        'today-warning',
      ]);
      const withAlerts = createDashboardReadModel(handle.client).snapshot();
      expect(withAlerts.tasks.attentionToday).toBe(list.total);
      expect(withAlerts.nextAction).toMatchObject({
        type: 'handle_failures',
        count: list.total,
        href: '/tasks?range=today&status=failed%2Cwarning',
      });
      handle.client.exec(`UPDATE tasks SET status='succeeded',error_summary=NULL,public_state='{}'
        WHERE id IN ('today-child','today-failed','today-warning','today-partial')`);
      const cleared = createDashboardReadModel(handle.client).snapshot();
      expect(cleared.tasks.attentionToday).toBe(0);
      expect(cleared.nextAction?.type).toBe('review_matches');

      // 5、同分按首次发现时间倒序。最高分被排除，近期更新的旧职位仍可入选。
      handle.client.exec(`
        INSERT INTO job_metadata
        SELECT 'score-' || j.id, j.id, 'match_result',
          json_set(m.value, '$.content_id', j.content_id,
            '$.total_score', CASE WHEN j.id='job-8' THEN 100 ELSE 85 END,
            '$.filter_status', CASE WHEN j.id='job-8' THEN 'excluded' ELSE 'eligible' END),
          m.created_at, m.updated_at
        FROM jobs j CROSS JOIN job_metadata m
        WHERE m.id='match-2' AND j.id NOT IN ('job-1','job-2','job-3')`);
      const ranked = createDashboardReadModel(handle.client).snapshot();
      expect(ranked.highlightJobs.map((job) => job.id)).toEqual([
        'job-1',
        'job-7',
        'job-6',
        'job-5',
        'job-4',
      ]);
    } finally {
      handle.close();
      await root.cleanup();
    }
  });
});
