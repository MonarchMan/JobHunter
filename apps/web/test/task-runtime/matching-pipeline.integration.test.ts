import { assertExamples } from '../../../../scripts/test/examples.js';
import { SqliteProfileDerivedDataManager } from '@jobhunter/matching/persistence/profile-derived-data-manager';
import { SqliteMatchingJobReader } from '@jobhunter/recruitment/persistence/matching-job-reader';
import { SqliteProfileIdentityReader } from '@jobhunter/user/persistence/profile-identity-reader';
import { AgentRunner } from '@jobhunter/common/agent';
import { SqliteJobHistoryReader } from '@jobhunter/recruitment/persistence/job-history-reader';
import {
  CurrentMatchQueryService,
  DeterministicMatchingService,
  MatchingBatchService,
  createJobAnalysis,
  createMatchRevisionTaskHandler,
  createBatchJobScoreTaskHandler,
  createManualJobScoreTaskHandler,
  createSyncScoringStage,
  MatchWorkflowService,
} from '@jobhunter/matching/application';
import type { TaskHandlerContext, TaskLogger } from '@jobhunter/common/tasks';
import { HandlerRegistry, TaskService } from '@jobhunter/common/tasks';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import {
  contentHash,
  parseId,
  utcInstant,
  type Clock,
  type IdGenerator,
  SystemIdGenerator,
} from '@jobhunter/common/domain';
import { makeNormalizedJob } from '@jobhunter/recruitment/testing';
import { jobId, revisionId, persistOfficialJob } from '../fixtures/official-job.js';
import { parseCandidateProfile } from '@jobhunter/user/domain';
import { FakeModelClient } from '@jobhunter/common/models';
import { seedProfile, testDatabase } from '../fixtures/database.js';
import { testContext, testClock } from '../fixtures/tasks.js';
import { describe, it, expect, vi } from 'vitest';
import {
  openSqliteDatabase,
  type SqliteDatabaseHandle,
} from '@jobhunter/common/persistence/connection';
import { SqliteAgentRunStore } from '@jobhunter/common/persistence/agent-runs';
import type { SqliteCandidateProfileRepository } from '@jobhunter/user/persistence';
import { SqliteMatchingRepository } from '@jobhunter/matching/persistence';
import { SqliteWebJobTraceRepository } from '@jobhunter/matching/persistence/web-job-trace-repository';
const profileId = parseId('018f0000-0000-7000-8000-000000000601', 'CandidateProfile');
const profileVersionId = parseId('018f0000-0000-7000-8000-000000000602', 'ProfileVersion');

const normalizedJob = makeNormalizedJob({
  title: '大模型 Agent 开发工程师',
  department: '平台研发',
  jobFamily: '研发',
  locations: ['深圳'],
  employmentType: '全职',
  experienceText: '要求 3 年以上研发经验',
  educationText: null,
  description: '负责 TypeScript Agent 框架和 RAG 检索系统研发。',
  publishedAt: utcInstant(1_700_000_000_000),
});
const profile = parseCandidateProfile({
  targetRoles: ['Agent 开发'],
  preferences: {
    locations: ['深圳'],
    companySizes: ['large'],
    employmentTypes: ['全职'],
    excludedTerms: [],
    remoteAccepted: null,
  },
  education: [],
  workExperience: [],
  projects: [],
  skills: [
    { name: 'TypeScript', level: 'proficient', evidence: [{ source: 'resume', quote: 'TS' }] },
    { name: 'RAG', level: 'proficient', evidence: [{ source: 'resume', quote: 'RAG' }] },
  ],
  domains: ['大模型应用'],
  yearsOfExperience: 5,
  managementExperience: false,
});

const advice = { highlights: [], gaps: [], preparation: ['核对岗位要求'] };
const usage = { inputTokens: 20, outputTokens: 10, estimatedCostMicros: 5 };
/** 按本次评分和建议开关生成结构化响应。 */
function modelOutput(
  score: number | null,
  includeAdvice: boolean,
  prefix = 'Type',
): { kind: 'output'; usage: typeof usage; output: unknown } {
  const understanding = {
    requiredSkills: [
      { value: 'TypeScript', evidence: [{ field: 'description', prefix, suffix: 'Script' }] },
      { value: 'RAG', evidence: [{ field: 'description', prefix: 'RAG', suffix: 'RAG' }] },
    ],
    preferredSkills: [],
    minimumYearsExperience: {
      value: 3,
      evidence: [{ field: 'experienceText', prefix: '3 年', suffix: '以上' }],
    },
    seniority: null,
    domains: [
      { value: '大模型应用', evidence: [{ field: 'title', prefix: '大模型', suffix: '大模型' }] },
    ],
  };
  return {
    kind: 'output',
    usage,
    output: {
      understanding,
      match: score === null ? null : { score, reasons: ['技能与方向高度重合'] },
      advice: includeAdvice ? advice : null,
    },
  };
}
async function setup(): Promise<{
  readonly handle: SqliteDatabaseHandle;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly matching: SqliteMatchingRepository;
  readonly profiles: SqliteCandidateProfileRepository;
  readonly context: TaskHandlerContext;
}> {
  const handle = await testDatabase();
  const clock = testClock();
  const ids = new SystemIdGenerator();
  persistOfficialJob(handle, normalizedJob);
  const profiles = seedProfile(handle.client, profile);
  return {
    handle,
    clock,
    ids,
    matching: new SqliteMatchingRepository(
      handle.client,
      new SqliteMatchingJobReader(handle.client),
      new SqliteProfileIdentityReader(handle.client),
      new SqliteAgentRunStore(handle.client),
    ),
    profiles,
    context: testContext(clock),
  };
}

/** 让每次调用都经过真实的 Agent 持久化，模型响应由当前用例指定。 */
function analysisRunner(
  fixture: Awaited<ReturnType<typeof setup>>,
  model: FakeModelClient,
): AgentRunner {
  return new AgentRunner({
    store: new SqliteAgentRunStore(fixture.handle.client),
    model,
    createId: () => fixture.ids.generate(),
    now: () => fixture.clock.now(),
  });
}
describe('matching persistence pipeline', () => {
  assertExamples([
    { rulesEnabled: true, modelEnabled: false, adviceEnabled: false },
    { rulesEnabled: false, modelEnabled: true, adviceEnabled: false },
    { rulesEnabled: false, modelEnabled: false, adviceEnabled: true },
    { rulesEnabled: true, modelEnabled: true, adviceEnabled: true },
  ])('honors the automatic output selection %j', async (automation) => {
    const fixture = await setup();
    const { rulesEnabled, modelEnabled, adviceEnabled } = automation;
    const instructions = { understanding: true, match: modelEnabled, advice: adviceEnabled };
    const model = new FakeModelClient([
      (request) => {
        expect(request.input).toMatchObject({
          outputs: instructions,
          title: normalizedJob.title,
          description: normalizedJob.description,
          company: { sizeCategory: 'large', industry: '大模型应用' },
          profile: { skills: profile.skills, preferences: profile.preferences },
        });
        return modelOutput(modelEnabled ? 90 : null, adviceEnabled);
      },
    ]);
    const runner = analysisRunner(fixture, model);
    const analysis = createJobAnalysis({ ...fixture, runner });
    const batches = new MatchingBatchService({
      calculator: new DeterministicMatchingService(fixture),
    });
    const stage = createSyncScoringStage({
      ...fixture,
      singleScoring: createManualJobScoreTaskHandler({
        analysis,
        matching: createMatchRevisionTaskHandler(batches),
        adviceEnabled: () => !adviceEnabled,
      }),
      automation: { readMatchingAutomation: () => automation },
    });
    const reportError = vi.fn<TaskLogger['error']>();
    const result = await stage.run({
      context: { ...fixture.context, logger: { ...fixture.context.logger, error: reportError } },
      jobIds: [jobId],
      previous: null,
      checkpoint: () => undefined,
    });
    expect(reportError.mock.calls).toEqual([]);
    expect(result).toMatchObject({
      kind: 'completed',
      progress: { items: [{ status: 'succeeded' }] },
    });
    expect(model.requests).toHaveLength(Number(modelEnabled || adviceEnabled));
    const latest = vi.fn(() => null);
    const traceRepository = new SqliteWebJobTraceRepository(
      fixture.handle.client,
      new SqliteJobHistoryReader(fixture.handle.client),
      fixture.profiles,
      { latest },
    );
    const trace = traceRepository.get(jobId);
    expect(trace.matches).toHaveLength(Number(rulesEnabled || modelEnabled));
    // 有建议时直接显示正文，只有缺少建议的评分才需要查询任务状态。
    if (adviceEnabled) expect(latest).not.toHaveBeenCalled();
    else
      expect(latest).toHaveBeenCalledExactlyOnceWith(
        'match.score-job',
        'jobRevisionId',
        revisionId,
      );
    if (modelEnabled && !rulesEnabled) {
      expect(trace.matches[0]).toMatchObject({
        totalScore: 90,
        components: [{ dimension: 'model', maximumScore: 100, score: 90 }],
        ruleOutcomes: [],
      });
    }
    if (adviceEnabled) {
      expect(trace.matches[0]?.advice ?? trace.standaloneAdvice).toEqual(
        trace.matches.length ? { status: 'available', content: advice } : advice,
      );
    }
    if (!rulesEnabled && !modelEnabled) {
      const derivedData = new SqliteProfileDerivedDataManager(fixture.handle.client);
      expect(derivedData.adviceAgentRunIds([profileVersionId])).toHaveLength(1);
      derivedData.deleteMatchesForVersions([profileVersionId]);
      expect(traceRepository.get(jobId).standaloneAdvice).toBeNull();
    }
  });

  assertExamples(['enrichment', 'match', 'advice'] as const)(
    'locks before reading while saving %s and releases the lock after commit',
    async (kind) => {
      const fixture = await setup();
      const writer = openSqliteDatabase({
        dataRoot: fixture.handle.dataRoot,
        runMigrations: false,
        busyTimeoutMs: 0,
      });
      try {
        const facts = {
          requiredSkills: [],
          preferredSkills: [],
          minimumYearsExperience: null,
          seniority: null,
          domains: [],
        };
        const enrichment = fixture.matching.saveEnrichment({
          id: parseId(fixture.ids.generate(), 'JobEnrichment'),
          jobRevisionId: revisionId,
          agentRunId: null,
          schemaVersion: 'test',
          contentHash: contentHash(facts),
          result: facts,
          createdAt: fixture.clock.now(),
        });
        const match = new DeterministicMatchingService(fixture).compute({
          jobRevisionId: revisionId,
          profileVersionId,
          jobEnrichmentId: enrichment.id,
        }).match;
        const jobs = new SqliteMatchingJobReader(fixture.handle.client);
        const read = jobs.getRevision.bind(jobs);
        const competingWrite = (): void => {
          writer.client
            .prepare('UPDATE companies SET updated_at=updated_at+1 WHERE id=?')
            .run(normalizedJob.companyId);
        };
        const blockedCodes: unknown[] = [];
        vi.spyOn(jobs, 'getRevision').mockImplementation((id) => {
          const result = read(id);
          // 在读取和写入之间插入真实的第二连接提交，重现 WAL 快照升级竞争。
          try {
            competingWrite();
          } catch (error) {
            blockedCodes.push(error instanceof Error && 'code' in error ? error.code : null);
          }
          return result;
        });
        const repository = new SqliteMatchingRepository(
          fixture.handle.client,
          jobs,
          new SqliteProfileIdentityReader(fixture.handle.client),
          new SqliteAgentRunStore(fixture.handle.client),
        );
        if (kind === 'enrichment') repository.saveEnrichment(enrichment);
        if (kind === 'match') repository.createOrGetMatch(match);
        if (kind === 'advice') {
          const result = advice;
          repository.saveAdvice({
            id: parseId(fixture.ids.generate(), 'MatchAdvice'),
            matchResultId: match.id,
            matchInputHash: match.inputHash,
            agentRunId: null,
            schemaVersion: 'test',
            contentHash: contentHash(result),
            result,
            createdAt: fixture.clock.now(),
          });
          expect(repository.getEnrichment(enrichment.id)).toMatchObject({
            agentRunId: null,
            result: facts,
          });
          expect(
            repository.getCurrentAdvice(match.id, {
              agentKey: 'job-analysis',
              definitionHash: 'test',
              modelConfigHash: 'test',
            }),
          ).toBeNull();
          const row = fixture.handle.client
            .prepare(
              "SELECT json_extract(value,'$.result') FROM job_metadata WHERE name='match_advice'",
            )
            .pluck()
            .get();
          expect(JSON.parse(String(row))).toEqual(advice);
        }
        expect(blockedCodes).toEqual(['SQLITE_BUSY']);
        expect(competingWrite).not.toThrow();
        expect(fixture.handle.client.pragma('foreign_key_check')).toEqual([]);
      } finally {
        writer.close();
      }
    },
  );

  it('enqueues one batch atomically and keeps the same task on idempotent submission', async () => {
    const fixture = await setup();
    const registry = new HandlerRegistry();
    registry.register(
      createBatchJobScoreTaskHandler(
        createManualJobScoreTaskHandler({
          analysis: createJobAnalysis({ unavailable: true }),
          matching: createMatchRevisionTaskHandler(null),
          adviceEnabled: () => false,
        }),
      ),
    );
    const tasks = new TaskService(
      {
        queue: new SqliteTaskRepository(fixture.handle.client),
        clock: fixture.clock,
        ids: fixture.ids,
      },
      registry,
    );
    const workflow = new MatchWorkflowService({ ...fixture, tasks });
    expect(() =>
      workflow.runForJobs({
        jobIds: [jobId, '018f0000-0000-7000-8000-000000009999'],
        mode: 'rules',
      }),
    ).toThrow();
    expect(tasks.count({ taskType: 'match.score-batch' })).toBe(0);
    const batch = {
      jobIds: [jobId, jobId],
      mode: 'rules' as const,
      idempotencyToken: 'batch-click',
    };
    const result = workflow.runForJobs(batch);
    expect(result).toHaveLength(1);
    expect(result[0]?.task).toMatchObject({
      taskType: 'match.score-batch',
      payload: { jobRevisionIds: [revisionId], profileVersionId },
    });
    expect(workflow.runForJobs(batch)[0]?.task.id).toBe(result[0]?.task.id);
    expect(tasks.count({ taskType: 'match.score-batch' })).toBe(1);
  });
  it('pre-filters job revisions by target roles and excluded terms before calculation', async () => {
    const fixture = await setup();
    const filter = { afterId: null, limit: 10, statuses: ['active', 'stale'] as const };
    const query = (options: {
      targetRoles?: string[];
      excludedTerms?: string[];
    }): readonly string[] => fixture.matching.listLatestRevisionIdsPage({ ...filter, ...options });
    expect(query({ targetRoles: ['Agent开发'] })).toEqual([revisionId]);
    expect(query({ targetRoles: ['大模型算法'] })).toEqual([]);
    expect(query({ excludedTerms: ['Agent开发'] })).toEqual([]);
  });
  it('runs the complete deterministic path without constructing a model client', async () => {
    const fixture = await setup();
    const service = new DeterministicMatchingService(fixture);
    service.ensureRuleset();
    const batches = new MatchingBatchService({ calculator: service });
    const handler = createMatchRevisionTaskHandler(batches);
    const input = { profileVersionId, jobRevisionId: revisionId, jobEnrichmentId: null };
    await expect(handler.execute(fixture.context, input)).resolves.toMatchObject({
      createdResults: 1,
    });
    expect(new CurrentMatchQueryService(fixture.matching).list({ profileId }).items).toMatchObject([
      {
        jobId,
        jobStatus: 'active',
        match: { profileVersionId, jobRevisionId: revisionId, jobEnrichmentId: null },
      },
    ]);
    const result = service.compute(input).match;
    expect(service.compute(input)).toEqual({ match: result, created: false });
    expect(fixture.matching.getMatch(result.id)).toEqual(result);
    expect(result.filterStatus).toBe('uncertain');
    await expect(
      batches.forRevision({ ...input, signal: fixture.context.signal }),
    ).resolves.toMatchObject({ existingResults: 1 });
    await expect(
      batches.forRevision({ ...input, signal: AbortSignal.abort() }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('calls one analysis Agent per score and stores advice with the same run', async () => {
    const fixture = await setup();
    const model = new FakeModelClient([90, 70].map((score) => modelOutput(score, true)));
    const runner = analysisRunner(fixture, model);
    const analysis = createJobAnalysis({ ...fixture, runner });
    const payload = { jobRevisionId: revisionId, profileVersionId, score: true, advice: true };
    const service = new DeterministicMatchingService(fixture);
    for (const expected of [90, 70]) {
      const result = await analysis.analyze(fixture.context, payload);
      const match = service.compute({
        jobRevisionId: revisionId,
        profileVersionId,
        jobEnrichmentId: result.jobEnrichmentId
          ? parseId(result.jobEnrichmentId, 'JobEnrichment')
          : null,
        modelScore: result.fitScore,
      }).match;
      expect(match.modelScore).toBe(expected);
      analysis.storeAdvice(match.id, result);
      const rows = fixture.handle.client
        .prepare(
          "SELECT name,json_extract(value,'$.agent_run_id') run FROM job_metadata WHERE name IN ('enrichment','match_advice')",
        )
        .all();
      expect(rows).toHaveLength(2);
      expect(rows.every((row: unknown) => (row as { run: string }).run === result.agentRunId)).toBe(
        true,
      );
    }
    expect(model.requests).toHaveLength(2);
    expect(fixture.handle.client.prepare('SELECT count(*) FROM agent_runs').pluck().get()).toBe(2);
    const latestMatch = fixture.handle.client
      .prepare("SELECT id FROM job_metadata WHERE name='match_result'")
      .pluck()
      .get() as string;
    fixture.handle.client
      .prepare(
        "UPDATE job_metadata SET value=json_set(value,'$.profile_version_id',?,'$.input_hash',lower(hex(zeroblob(32)))) WHERE id=?",
      )
      .run('018f0000-0000-7000-8000-00000000ffff', latestMatch);
    expect(() =>
      analysis.storeAdvice(latestMatch, {
        inputIdentity: { jobRevisionId: revisionId, profileVersionId },
        jobEnrichmentId: null,
        fitScore: 70,
        fitReasons: [],
        advice: { highlights: [], gaps: [], preparation: ['旧建议'] },
        agentRunId: '018f0000-0000-7000-8000-00000000fffe',
      }),
    ).toThrow('评分输入已变化');
  });

  it('纠正请求定位错误锚点，模型只接收定位契约，业务仅保存原文', async () => {
    const fixture = await setup();
    const model = new FakeModelClient([modelOutput(80, false, '错误锚点'), modelOutput(80, false)]);
    const analysis = createJobAnalysis({ ...fixture, runner: analysisRunner(fixture, model) });
    const result = await analysis.analyze(fixture.context, {
      jobRevisionId: revisionId,
      profileVersionId,
      score: true,
      advice: false,
    });
    const contract = JSON.stringify(model.requests[0]?.outputJsonSchema);
    expect(contract).toContain('"prefix"');
    expect(contract).not.toContain('"quote"');
    expect(model.requests[1]?.repair?.validationSummary).toContain(
      'understanding.requiredSkills[0].evidence[0] (description) 前缀未找到',
    );
    expect(model.requests[1]?.repair?.validationSummary).not.toContain('错误锚点');
    if (!result.jobEnrichmentId) throw new Error('纠正后应保存职位理解');
    const saved = fixture.matching.getEnrichment(parseId(result.jobEnrichmentId, 'JobEnrichment'));
    expect(saved?.result.requiredSkills[0]?.evidence).toEqual([
      { field: 'description', quote: 'TypeScript' },
    ]);
  });

  it('corrects invalid enabled sections within one logical run and skips model work for disabled sections', async () => {
    const fixture = await setup();
    const model = new FakeModelClient([
      {
        kind: 'output',
        output: { understanding: null, match: null, advice: null },
        usage,
      },
      modelOutput(null, true),
    ]);
    const runner = analysisRunner(fixture, model);
    const analysis = createJobAnalysis({ ...fixture, runner });
    const result = await analysis.analyze(fixture.context, {
      jobRevisionId: revisionId,
      profileVersionId,
      score: false,
      advice: true,
    });
    expect(result.jobEnrichmentId).not.toBeNull();
    expect(result).toMatchObject({
      fitScore: null,
      advice: { preparation: ['核对岗位要求'] },
    });
    expect(model.requests).toHaveLength(2);
    expect(model.requests[0]?.input).toMatchObject({
      outputs: { understanding: true, match: false, advice: true },
    });
    expect(fixture.handle.client.prepare('SELECT count(*) FROM agent_runs').pluck().get()).toBe(1);
    expect(fixture.handle.client.prepare('SELECT status FROM agent_runs').pluck().get()).toBe(
      'succeeded',
    );
    await analysis.analyze(fixture.context, {
      jobRevisionId: revisionId,
      profileVersionId,
      score: false,
      advice: false,
    });
    expect(model.requests).toHaveLength(2);
  });

  it('does not disguise persistence failure as model degradation on the final attempt', async () => {
    const fixture = await setup();
    const model = new FakeModelClient([modelOutput(80, false)]);
    const runner = analysisRunner(fixture, model);
    const save = vi.spyOn(fixture.matching, 'saveEnrichment').mockImplementation(() => {
      throw new Error('storage unavailable');
    });
    await expect(
      createJobAnalysis({ ...fixture, runner }).analyze(
        { ...fixture.context, attempt: 3 },
        { jobRevisionId: revisionId, profileVersionId, score: true, advice: false },
      ),
    ).rejects.toThrow('storage unavailable');
    save.mockRestore();
  });

  it('stores compact current metadata with stable identity and rejects stale advice and inputs', async () => {
    const fixture = await setup();
    const service = new DeterministicMatchingService(fixture);
    const base = { profileVersionId, jobRevisionId: revisionId, jobEnrichmentId: null };
    const first = service.compute({
      ...base,
      modelScore: 80,
      modelReasons: ['项目经验匹配'],
    }).match;
    const row = fixture.handle.client
      .prepare("SELECT * FROM job_metadata WHERE name='match_result'")
      .get() as { id: string; value: string; created_at: number; updated_at: number };
    const value = JSON.parse(row.value) as {
      model: unknown;
      components: Record<string, unknown>[];
      risk_results: string[];
      unknown_rules: string[];
    };
    expect(value.model).toEqual({ score: 80, reasons: ['项目经验匹配'] });
    expect(
      value.components.every(
        (c: Record<string, unknown>) =>
          Object.keys(c).sort().join(',') === 'dimension,max_score,score',
      ),
    ).toBe(true);
    expect(value.risk_results.every((id: unknown) => typeof id === 'string')).toBe(true);
    expect(value.unknown_rules.every((id: unknown) => typeof id === 'string')).toBe(true);
    expect(row.value).not.toContain('未设置');
    const second = service.compute({ ...base, modelScore: 65, modelReasons: ['经历待补充'] }).match;
    expect(second.id).toBe(first.id);
    expect(second.inputHash).not.toBe(first.inputHash);
    expect(
      fixture.handle.client
        .prepare("SELECT count(*) FROM job_metadata WHERE name='match_result'")
        .pluck()
        .get(),
    ).toBe(1);
    expect(
      fixture.handle.client
        .prepare('SELECT created_at FROM job_metadata WHERE id=?')
        .pluck()
        .get(first.id),
    ).toBe(row.created_at);
    expect(() =>
      fixture.matching.saveAdvice({
        id: parseId(fixture.ids.generate(), 'MatchAdvice'),
        matchResultId: first.id,
        matchInputHash: first.inputHash,
        agentRunId: fixture.ids.generate(),
        schemaVersion: 'test',
        contentHash: contentHash({}),
        result: { highlights: [], gaps: [], preparation: [] },
        createdAt: fixture.clock.now(),
      }),
    ).toThrow('Scoring changed');
    fixture.handle.client
      .prepare('UPDATE profile_versions SET is_current=0 WHERE id=?')
      .run(profileVersionId);
    expect(() => service.compute(base)).toThrow('Profile changed');
    fixture.handle.client
      .prepare('UPDATE profile_versions SET is_current=1 WHERE id=?')
      .run(profileVersionId);
    fixture.handle.client
      .prepare('UPDATE jobs SET content_hash=?,content_id=? WHERE id=?')
      .run('f'.repeat(64), fixture.ids.generate(), jobId);
    expect(fixture.handle.client.prepare('SELECT count(*) FROM job_metadata').pluck().get()).toBe(
      0,
    );
    expect(() => service.compute(base)).toThrow('Job revision does not exist');
    expect(fixture.handle.client.pragma('foreign_key_check')).toEqual([]);
  });
});
