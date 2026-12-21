import { assertExamples } from '../../../scripts/test/examples.js';
import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { makeCandidateProfile } from '@jobhunter/user/testing';
import { describe, expect, it, vi } from 'vitest';
import { SqliteWebSourceRepository } from '@jobhunter/recruitment/persistence/web-source-repository';
import { createLocalWebContainer } from '../src/server/container.js';
import { nextPageHref, parseWebJobQuery } from '../src/server/job-query.js';
import { seedPlatformJobs } from './fixtures/platform-jobs.js';
import { readFile } from 'node:fs/promises';
import { SqliteJobQueryRepository } from '@jobhunter/recruitment/persistence/job-query-repository';
import { SqliteJobScoreReader } from '@jobhunter/matching/persistence/job-score-reader';
import { parseId } from '@jobhunter/common/domain';

/** 构造测试输入或执行断言的辅助逻辑。 */
function seedJobs(dataRoot: string): void {
  const database = openSqliteDatabase({ dataRoot });
  const profile = JSON.stringify(makeCandidateProfile({ targetRoles: ['研发'] }));
  try {
    seedPlatformJobs(database);
    // 同名平台公司先于官网写入，确保查询不依赖全库 LIMIT 1 的偶然顺序。
    database.client
      .prepare(
        "UPDATE companies SET name='腾讯' WHERE id IN (SELECT company_id FROM company_external_identities)",
      )
      .run();
    database.client
      .prepare(
        `INSERT INTO companies
         (id, slug, name, aliases_json, enabled, created_at, updated_at)
         VALUES ('018f0000-0000-7000-8000-000000000101', 'tencent', '腾讯', '["鹅厂"]', 1, 1, 1)`,
      )
      .run();
    database.client
      .prepare(
        `INSERT INTO source_channels
         (id, company_id, channel, slug, enabled, created_at, updated_at)
         VALUES ('018f0000-0000-7000-8200-000000010103',
                 '018f0000-0000-7000-8000-000000000101', 'social',
                 'tencent-social', 1, 1, 1)`,
      )
      .run();
    database.client
      .prepare(
        `INSERT INTO job_sources
         (id, company_id, channel_id, slug, adapter_key, base_url, config_json,
          sync_policy_version, sync_policy_json, enabled, support_status, health_status,
          consecutive_failures, created_at, updated_at)
         VALUES ('018f0000-0000-7000-8000-000000000201',
          '018f0000-0000-7000-8000-000000000101',
          '018f0000-0000-7000-8200-000000010103', 'tencent-social', 'tencent.social',
          'https://careers.tencent.com', '{}', 'v1', '{}', 1, 'supported',
          'healthy', 0, 1, 1)`,
      )
      .run();
    const insert = database.client.prepare(
      `INSERT INTO jobs
       (id, company_id, source_id, external_job_id, title, department, job_family,
        recruitment_category, locations_json, description, detail_url, apply_url, status, missing_count,
        content_hash, first_seen_at, last_seen_at, created_at, updated_at)
       VALUES (?, '018f0000-0000-7000-8000-000000000101',
        '018f0000-0000-7000-8000-000000000201', ?, ?, '大模型平台', '研发', 'internship', ?, ?, ?, ?,
        ?, 0, ?, 1, 1, 1, ?)`,
    );
    insert.run(
      '018f0000-0000-7000-8000-000000000401',
      'web-job-1',
      'Agent 开发工程师',
      '["北京"]',
      '建设 Agent 平台',
      'https://careers.tencent.com/job/1',
      'https://careers.tencent.com/apply/1',
      'active',
      'hash-1',
      3,
    );
    insert.run(
      '018f0000-0000-7000-8000-000000000402',
      'web-job-2',
      '大模型应用工程师',
      '["深圳"]',
      '开发大模型应用',
      'https://careers.tencent.com/job/2',
      'https://careers.tencent.com/apply/2',
      'stale',
      'hash-2',
      2,
    );
    insert.run(
      '018f0000-0000-7000-8000-000000000403',
      'web-job-3',
      '历史算法工程师',
      '["上海"]',
      '职位已关闭',
      'https://careers.tencent.com/job/3',
      'https://careers.tencent.com/apply/3',
      'closed',
      'hash-3',
      1,
    );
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
    database.client
      .prepare(
        `INSERT INTO candidate_profiles (id, name, created_at, updated_at)
         VALUES ('018f0000-0000-7000-8000-000000000601', '测试画像', 1, 1)`,
      )
      .run();
    database.client
      .prepare(
        `WITH profile_input (id, profile_id, version_no, profile_json, content_hash, is_current, created_at) AS (VALUES ('018f0000-0000-7000-8000-000000000602', '018f0000-0000-7000-8000-000000000601', 1, ?, ?, 1, 1))
INSERT INTO profile_versions (id,profile_id,version_no,content_hash,is_current,created_at,matching_constraints_json,basic_info_json,target_roles_json,intended_roles_json,preferences_json,education_json,work_experience_json,projects_json,works_json,competitions_json,certificates_json,languages_json,professional_skills,self_evaluation,skills_json,domains_json,years_of_experience,management_experience)
SELECT id,profile_id,version_no,content_hash,is_current,created_at,COALESCE(json_extract(profile_json,'$.matchingConstraints'),'{}'),COALESCE(json_extract(profile_json,'$.basicInfo'),'{}'),COALESCE(json_extract(profile_json,'$.targetRoles'),'[]'),COALESCE(json_extract(profile_json,'$.intendedRoles'),'[]'),COALESCE(json_extract(profile_json,'$.preferences'),'{}'),COALESCE(json_extract(profile_json,'$.education'),'[]'),COALESCE(json_extract(profile_json,'$.workExperience'),'[]'),COALESCE(json_extract(profile_json,'$.projects'),'[]'),COALESCE(json_extract(profile_json,'$.works'),'[]'),COALESCE(json_extract(profile_json,'$.competitions'),'[]'),COALESCE(json_extract(profile_json,'$.certificates'),'[]'),COALESCE(json_extract(profile_json,'$.languages'),'[]'),json_extract(profile_json,'$.professionalSkills'),json_extract(profile_json,'$.selfEvaluation'),COALESCE(json_extract(profile_json,'$.skills'),'[]'),COALESCE(json_extract(profile_json,'$.domains'),'[]'),json_extract(profile_json,'$.yearsOfExperience'),json_extract(profile_json,'$.managementExperience') FROM profile_input`,
      )
      .run(profile, 'e'.repeat(64));

    database.client
      .prepare(
        `INSERT INTO job_metadata(id,job_id,name,value,created_at,updated_at) VALUES ( '018f0000-0000-7000-8000-000000000604',(SELECT id FROM jobs WHERE content_id='018f0000-0000-7000-8000-000000000503'),'match_result',json_object('content_id','018f0000-0000-7000-8000-000000000503','profile_version_id','018f0000-0000-7000-8000-000000000602','enrichment_id',NULL,'rules_hash','fixture','filter_status','eligible','total_score',78,'input_hash','match-hash','components',json((SELECT json_group_array(json_object('dimension',json_extract(c.value,'$.dimension'),'score',json_extract(c.value,'$.score'),'max_score',json_extract(c.value,'$.maximumScore'))) FROM json_each('[{"dimension":"skills","score":28,"maximumScore":35,"matchedEvidence":[{"source":"profile","path":"/skills/0","summary":"具备 Agent 开发经验"}],"missingEvidence":["生产级评测经验"],"uncertainties":[]}]') c WHERE json_extract(c.value,'$.dimension')!='model')),'risk_results',json((SELECT json_group_array(json_extract(r.value,'$.ruleId')) FROM json_each('[{"ruleId":"location","status":"pass","evidence":[{"source":"preference","path":"/preferences/locations","summary":"接受北京"}],"explanation":"地点符合偏好"}]') r WHERE json_extract(r.value,'$.status')='fail')),'unknown_rules',json((SELECT json_group_array(json_extract(r.value,'$.ruleId')) FROM json_each('[{"ruleId":"location","status":"pass","evidence":[{"source":"preference","path":"/preferences/locations","summary":"接受北京"}],"explanation":"地点符合偏好"}]') r WHERE json_extract(r.value,'$.status')='unknown')),'model',NULL),3,3 )`,
      )
      .run();
  } finally {
    database.close();
  }
}

describe('Web job listing', () => {
  it('keeps task job scopes exact across pagination and changed content revisions', async () => {
    const root = await createTemporaryDataRoot('jobhunter-task-job-scope-');
    try {
      seedJobs(root.path);
      const database = openSqliteDatabase({ dataRoot: root.path });
      const batch = '018f0000-0000-7000-8000-000000000990';
      const jobIds = [
        '018f0000-0000-7000-8000-000000000401',
        '018f0000-0000-7000-8000-000000000403',
      ];
      const revisions = [
        '018f0000-0000-7000-8000-000000000991',
        '018f0000-0000-7000-8000-000000000992',
      ];
      const profile = '018f0000-0000-7000-8000-000000000602';
      const profileTask = '018f0000-0000-7000-8000-000000000993';
      const profileId = '018f0000-0000-7000-8000-000000000601';
      database.client
        .prepare(
          `INSERT INTO tasks (id,task_type,private_state,status,idempotency_key,available_at,created_at) VALUES (?,'resume.profile.extract',?,'failed',?,0,0)`,
        )
        .run(profileTask, JSON.stringify({ profileId }), profileTask);
      const platformTask = database.client
        .prepare("SELECT id FROM tasks WHERE task_type='platform.boss'")
        .pluck()
        .get() as string;
      database.client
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
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }));
      try {
        expect(container.services.diagnostics.getTask(profileTask)?.navigation?.profileId).toBe(
          profileId,
        );
        const scope = {
          taskId: batch,
          source: 'official',
          category: 'all',
          status: 'active,stale,closed',
          limit: '1',
        };
        const first = container.services.webJobs.list(parseWebJobQuery(scope));
        const second = container.services.webJobs.list(parseWebJobQuery({ ...scope, page: '2' }));
        expect(first.page.total).toBe(2);
        expect([...first.items, ...second.items].map((job) => job.id).sort()).toEqual(
          [...jobIds].sort(),
        );
        expect(container.services.diagnostics.getTask(batch)?.navigation).toMatchObject({
          profileVersionId: profile,
          jobScopes: [{ sourceKind: 'official', count: 2 }],
        });
        const platform = container.services.webJobs.list(
          parseWebJobQuery({ source: 'platform', category: 'all', taskId: platformTask }),
        );
        expect(platform.page.total).toBe(2);
        expect(platform.items.every((job) => job.title.startsWith('BOSS'))).toBe(true);
        expect(
          container.services.webJobs.list(
            parseWebJobQuery({ source: 'platform', category: 'all', taskId: batch }),
          ).page.total,
        ).toBe(0);
      } finally {
        container.close();
        database.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  assertExamples(['updated_desc', 'published_desc', 'score_desc'] as const)(
    'keeps %s globally correct without materializing all profile scores',
    async (sort) => {
      const root = await createTemporaryDataRoot('jobhunter-page-scores-');
      try {
        seedJobs(root.path);
        const database = openSqliteDatabase({ dataRoot: root.path });
        try {
          const profile = parseId('018f0000-0000-7000-8000-000000000602', 'ProfileVersion');
          const jobId = (suffix: number): string =>
            `018f0000-0000-7000-8000-${String(suffix).padStart(12, '0')}`;
          // 1、最高分刻意放在时间顺序的后页，零分、旧内容和未评分分别覆盖。
          const insertJob = database.client.prepare(`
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
          database.client
            .prepare('UPDATE jobs SET content_id = ?, published_at = 200 WHERE id = ?')
            .run(jobId(502), jobId(402));
          database.client
            .prepare('UPDATE jobs SET published_at = 100 WHERE id = ?')
            .run(jobId(401));
          const insertScore = database.client.prepare(`INSERT INTO job_metadata
            (id, job_id, name, value, created_at, updated_at) VALUES (?, ?, 'match_result', ?, 1, 1)`);
          for (const [job, content, score, version] of [
            [402, 502, 95, profile],
            [404, 504, 0, profile],
            [405, 999, 100, profile],
            [403, 503, 60, profile],
          ] as const) {
            insertScore.run(
              jobId(job + 1000),
              jobId(job),
              JSON.stringify({
                content_id: jobId(content),
                profile_version_id: version,
                total_score: score,
              }),
            );
          }
          const reader = new SqliteJobScoreReader(database.client);
          const scores = vi.spyOn(reader, 'scores');
          const relation = vi.spyOn(reader, 'relation');
          const repository = new SqliteJobQueryRepository(database.client, reader);
          const expected =
            sort === 'updated_desc'
              ? [405, 404, 401, 402]
              : sort === 'published_desc'
                ? [405, 404, 402, 401]
                : [402, 401, 404, 405];
          const expectedScores = new Map([
            [401, 78],
            [402, 95],
            [404, 0],
            [405, null],
          ]);
          const contentIds = new Map([
            [401, 503],
            [402, 502],
            [404, 504],
            [405, 505],
          ]);
          const filter = {
            sourceKind: 'official' as const,
            statuses: ['active', 'stale'] as const,
            profileVersionId: profile,
            sort,
            pageSize: 1,
          };
          // 2、逐页精确断言；时间排序读取范围不能包含下一页探测行。
          for (const [index, suffix] of expected.entries()) {
            scores.mockClear();
            relation.mockClear();
            const page = repository.query({ ...filter, page: index + 1 });
            expect(page.total).toBe(4);
            expect(page.items.map((item) => [item.id, item.score])).toEqual([
              [jobId(suffix), expectedScores.get(suffix)],
            ]);
            if (sort === 'score_desc') {
              expect(scores).not.toHaveBeenCalled();
              expect(relation).toHaveBeenCalledWith(profile);
            } else {
              expect(scores).toHaveBeenCalledExactlyOnceWith(profile, [
                jobId(contentIds.get(suffix) ?? 0),
              ]);
              expect(relation).not.toHaveBeenCalled();
            }
          }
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
          // 4、游标顺序与数字分页相同；详情保持最高分，其他画像不借用已有评分。
          let cursor: string | undefined;
          const seen: string[] = [];
          for (const expectedId of expected) {
            const page = repository.query({ ...filter, ...(cursor ? { cursor } : {}) });
            expect(page.items[0]?.id).toBe(jobId(expectedId));
            seen.push(...page.items.map((item) => item.id));
            cursor = page.nextCursor ?? undefined;
          }
          expect(seen).toEqual(expected.map(jobId));
          expect(cursor).toBeUndefined();
          expect(repository.get(parseId(jobId(401), 'Job'), profile)?.score).toBe(78);
          expect(repository.get(parseId(jobId(405), 'Job'), profile)?.score).toBeNull();
          const otherProfile = parseId(jobId(998), 'ProfileVersion');
          expect(
            repository.query({ ...filter, page: 1, profileVersionId: otherProfile }).items[0]
              ?.score,
          ).toBeNull();
          scores.mockClear();
          expect(repository.query({ ...filter, page: 1, search: '无匹配样本' }).total).toBe(0);
          expect(scores).not.toHaveBeenCalled();
          const prepare = vi.spyOn(database.client, 'prepare');
          expect(reader.scores(profile, [])).toEqual([]);
          expect(prepare).not.toHaveBeenCalled();
          prepare.mockRestore();
          // 5、同分必须按职位 ID 稳定排列，跨页游标不能重复或漏项。
          database.client
            .prepare(
              "UPDATE job_metadata SET value = json_set(value, '$.total_score', 78) WHERE job_id = ? AND name = 'match_result'",
            )
            .run(jobId(402));
          const tied = repository.query({ ...filter, sort: 'score_desc', page: 1 });
          expect(tied.items[0]?.id).toBe(jobId(401));
          expect(
            repository.query({ ...filter, sort: 'score_desc', cursor: tied.nextCursor ?? '' })
              .items[0]?.id,
          ).toBe(jobId(402));
        } finally {
          database.close();
        }
      } finally {
        await root.cleanup();
      }
    },
  );

  it('returns and sorts source dates independently of local content and observation times', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-job-dates-');
    try {
      seedJobs(root.path);
      const database = openSqliteDatabase({ dataRoot: root.path });
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }));
      try {
        // 1、来源日期决定 published_desc 顺序，不能受本地写入时间影响。
        database.client
          .prepare("UPDATE jobs SET published_at = 100 WHERE external_job_id = 'web-job-1'")
          .run();
        database.client
          .prepare("UPDATE jobs SET published_at = 200 WHERE external_job_id = 'web-job-2'")
          .run();
        const query = parseWebJobQuery({});
        expect(query.sort).toBe('published_desc');
        expect(container.services.settings.get().jobListPreferences.defaultSort).toBe(
          'published_desc',
        );
        expect(container.services.webJobs.list(query).items).toMatchObject([
          {
            title: '大模型应用工程师',
            publishedAt: new Date(200).toISOString(),
            updatedAt: new Date(2).toISOString(),
          },
          {
            title: 'Agent 开发工程师',
            publishedAt: new Date(100).toISOString(),
            updatedAt: new Date(3).toISOString(),
          },
        ]);
        // 1.a、显式排序仍优先，不能被默认发布时间顺序覆盖。
        expect(
          container.services.webJobs.list(parseWebJobQuery({ sort: 'updated_desc' })).items[0]
            ?.title,
        ).toBe('Agent 开发工程师');
        // 2、来源更新日期后读取新值；缺失值保持 null 并排后，不用本地日期补齐。
        database.client
          .prepare("UPDATE jobs SET published_at = 300 WHERE external_job_id = 'web-job-1'")
          .run();
        database.client
          .prepare("UPDATE jobs SET published_at = NULL WHERE external_job_id = 'web-job-2'")
          .run();
        expect(container.services.webJobs.list(query).items).toMatchObject([
          { title: 'Agent 开发工程师', publishedAt: new Date(300).toISOString() },
          { title: '大模型应用工程师', publishedAt: null },
        ]);
        // 2.a、合法的零时间也排在未知之前，并验证跨页仍按新到旧连续。
        database.client
          .prepare("UPDATE jobs SET published_at = 0 WHERE external_job_id = 'web-job-2'")
          .run();
        database.client
          .prepare("UPDATE jobs SET published_at = NULL WHERE external_job_id = 'web-job-1'")
          .run();
        const firstPage = container.services.webJobs.list(parseWebJobQuery({ limit: '1' }));
        expect(firstPage.items[0]).toMatchObject({
          title: '大模型应用工程师',
          publishedAt: new Date(0).toISOString(),
        });
        expect(
          container.services.webJobs.list(parseWebJobQuery({ limit: '1', page: '2' })).items[0],
        ).toMatchObject({ title: 'Agent 开发工程师', publishedAt: null });
        expect(
          container.services.webJobs
            .list(parseWebJobQuery({ source: 'platform' }))
            .items.every((item) => item.publishedAt === null),
        ).toBe(true);
      } finally {
        container.close();
        database.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('keeps filters in URLs and uses stable forward cursors with closed hidden by default', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-jobs-');
    try {
      seedJobs(root.path);
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }));
      try {
        const query = parseWebJobQuery({ company: '腾讯', limit: '1' });
        const first = container.services.webJobs.list(query);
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
        const second = container.services.webJobs.list(secondQuery);
        expect(second.items).toMatchObject([{ status: 'stale', locations: ['深圳'] }]);
        expect([...first.items, ...second.items]).not.toContainEqual(
          expect.objectContaining({ status: 'closed' }),
        );

        const closed = container.services.webJobs.list(parseWebJobQuery({ status: 'closed' }));
        expect(closed.items).toMatchObject([{ title: '历史算法工程师', status: 'closed' }]);
        const located = container.services.webJobs.list(parseWebJobQuery({ location: '北京' }));
        expect(located.items.map((item) => item.title)).toEqual(['Agent 开发工程师']);
        // 1、未知招聘类别的平台职位默认可见，官网默认视图不混入平台。
        expect(container.services.webJobs.list(parseWebJobQuery({})).page.total).toBe(2);
        const allPlatforms = container.services.webJobs.list(
          parseWebJobQuery({ source: 'platform' }),
        );
        expect(allPlatforms.page.total).toBe(3);
        expect(allPlatforms.items.every((item) => item.recruitmentCategory === null)).toBe(true);
        // 2、provider 与关键词筛选共同作用于计数和数字分页。
        const platformFilter = {
          source: 'platform',
          provider: 'boss',
          company: '腾讯',
          q: '平台工程师',
          limit: '1',
        };
        const platformFirst = container.services.webJobs.list(parseWebJobQuery(platformFilter));
        const platformSecond = container.services.webJobs.list(
          parseWebJobQuery({ ...platformFilter, page: '2' }),
        );
        expect(platformFirst.page.total).toBe(2);
        expect(platformSecond.page.total).toBe(2);
        expect(platformSecond.items[0]?.id).not.toBe(platformFirst.items[0]?.id);
        expect(platformFirst.items[0]?.title).toContain('BOSS');
        expect(platformSecond.items[0]?.title).toContain('BOSS');
        expect(
          container.services.webJobs.list(
            parseWebJobQuery({ source: 'platform', provider: 'zhilian', company: '腾讯' }),
          ).page.total,
        ).toBe(1);
        expect(
          container.services.webJobs.list(parseWebJobQuery({ source: 'platform', company: '腾讯' }))
            .page.total,
        ).toBe(3);
        expect(
          container.services.webJobs.list(
            parseWebJobQuery({ source: 'platform', category: 'internship' }),
          ).page.total,
        ).toBe(0);

        const detail = container.services.webJobDetails.get(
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
              components: [
                { dimension: 'skills', score: 28, maximumScore: 35, matchedEvidence: [] },
              ],
              ruleOutcomes: [],
              advice: { status: 'not_requested' },
            },
          ],
        });
      } finally {
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('rejects malformed score and status filters at the HTTP boundary parser', () => {
    expect(() => parseWebJobQuery({ minScore: 'NaN' })).toThrow();
    expect(() => parseWebJobQuery({ status: 'unknown' })).toThrow();
    expect(() => parseWebJobQuery({ source: 'invalid' })).toThrow();
    expect(() => parseWebJobQuery({ source: 'platform', provider: 'invalid' })).toThrow();
  });

  it('keeps filters and pagination unchanged when the category publication index is installed', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-index-');
    try {
      seedJobs(root.path);
      const database = openSqliteDatabase({ dataRoot: root.path });
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }));
      try {
        // 1、在独立夹具内移除索引建立基线，保留零日期与未知日期两种边界。
        database.client.exec(
          "UPDATE jobs SET published_at=CASE WHEN external_job_id='web-job-1' THEN 0 ELSE NULL END",
        );
        database.client.exec('DROP INDEX jobs_category_published_page_idx');
        const filters = [
          {},
          { limit: '1' },
          { limit: '1', page: '2' },
          { page: '999' },
          { sort: 'updated_desc' },
          { status: 'active,stale,closed' },
          { category: 'all' },
          { category: 'social' },
          { company: '腾讯' },
          { company: '鹅厂' },
          { q: 'Agent' },
          { location: '不存在' },
          { sort: 'score_desc', profile: '018f0000-0000-7000-8000-000000000602' },
          { minScore: '70', profile: '018f0000-0000-7000-8000-000000000602' },
          { source: 'platform' },
          { source: 'platform', provider: 'boss', limit: '1', page: '2' },
        ];
        const before = filters.map((filter) =>
          container.services.webJobs.list(parseWebJobQuery(filter)),
        );
        const records = database.client.prepare('SELECT * FROM jobs ORDER BY id').all();
        const sql = await readFile(
          new URL(
            '../../../packages/common/migrations/legacy/0067_job_category_published_index.sql',
            import.meta.url,
          ),
          'utf8',
        );
        database.client.exec(sql);
        // 2、索引只改变访问路径，不允许改变职位内容、总数、评分或稳定分页。
        expect(
          filters.map((filter) => container.services.webJobs.list(parseWebJobQuery(filter))),
        ).toEqual(before);
        expect(database.client.prepare('SELECT * FROM jobs ORDER BY id').all()).toEqual(records);
        const plan = database.client
          .prepare(
            "EXPLAIN QUERY PLAN SELECT id FROM jobs WHERE recruitment_category='internship' ORDER BY COALESCE(published_at,-1) DESC,id ASC LIMIT 20",
          )
          .all();
        expect(JSON.stringify(plan)).toContain('jobs_category_published_page_idx');
        expect(JSON.stringify(plan)).not.toContain('TEMP B-TREE');
      } finally {
        container.close();
        database.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('loads unique official company choices without reading task history, including disabled sources', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-company-options-');
    try {
      seedJobs(root.path);
      const database = openSqliteDatabase({ dataRoot: root.path });
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }));
      try {
        const expected = container.services.webSources.companyNames();
        database.client.exec("UPDATE job_sources SET enabled=0 WHERE source_kind='official'");
        // 1、平台公司设置独有名字，不能混入官网选项；停用不删除官网公司。
        database.client.exec(
          "UPDATE companies SET name='仅平台公司' WHERE id IN (SELECT company_id FROM company_external_identities)",
        );
        expect(container.services.webSources.companyNames()).toEqual(expected);
        expect(container.services.webSources.companyNames()).not.toContain('仅平台公司');
        expect(new Set(container.services.webSources.companyNames()).size).toBe(expected.length);
        const prepare = vi.spyOn(database.client, 'prepare');
        expect(new SqliteWebSourceRepository(database.client).companyNames()).toContain('腾讯');
        expect(prepare).toHaveBeenCalledOnce();
        expect(String(prepare.mock.calls[0]?.[0])).not.toMatch(
          /tasks|application_settings|public_state/,
        );
        prepare.mockRestore();
      } finally {
        container.close();
        database.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('filters official jobs and company choices by enabled industry without hiding platform jobs', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-job-extension-visibility-');
    try {
      seedJobs(root.path);
      const database = openSqliteDatabase({ dataRoot: root.path });
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }));
      try {
        const officialBefore = container.services.webJobs.list(parseWebJobQuery({}));
        const platformBefore = container.services.webJobs.list(
          parseWebJobQuery({ source: 'platform' }),
        );
        const storedJobs = database.client.prepare('SELECT count(*) FROM jobs').pluck().get();
        expect(officialBefore.page.total).toBeGreaterThan(0);
        expect(platformBefore.page.total).toBeGreaterThan(0);

        // 1、停用全部行业只影响官网列表投影，不删除职位，也不影响平台列表。
        for (const extension of container.services.extensions.list())
          if (extension.kind === 'industry') container.services.extensions.set(extension.id, false);
        expect(container.services.webSources.companyNames()).toEqual([]);
        expect(container.services.webJobs.list(parseWebJobQuery({})).page.total).toBe(0);
        expect(
          container.services.webJobs.list(parseWebJobQuery({ source: 'platform' })).page.total,
        ).toBe(platformBefore.page.total);
        expect(database.client.prepare('SELECT count(*) FROM jobs').pluck().get()).toBe(storedJobs);

        // 2、恢复任一所属行业后，公司选项、官网职位和多公司并集查询一并恢复。
        container.services.extensions.set('industry.internet-technology', true);
        expect(container.services.webSources.companyNames()).toContain('腾讯');
        const restored = container.services.webJobs.list(
          parseWebJobQuery({ company: '腾讯,不存在的公司' }),
        );
        expect(restored.page.total).toBe(officialBefore.page.total);
        expect(restored.items.every((job) => job.companyName === '腾讯')).toBe(true);
      } finally {
        container.close();
        database.close();
      }
    } finally {
      await root.cleanup();
    }
  });
});
