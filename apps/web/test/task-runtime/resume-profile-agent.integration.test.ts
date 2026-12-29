import { SqliteProfileDerivedDataManager } from '@jobhunter/matching/persistence/profile-derived-data-manager';
import { AgentRunner, ModelClientError, type ModelRequest } from '@jobhunter/common/agent';
import {
  CandidateProfileService,
  createResumeProfileTaskHandler,
  createResumePolishTaskHandler,
} from '@jobhunter/user/profile';
import type { TaskHandlerContext, TaskExecutionError } from '@jobhunter/common/tasks';
import { testDatabase } from '../fixtures/database.js';
import type { SqliteDatabaseHandle } from '@jobhunter/common/persistence/connection';
import { describe, expect, it } from 'vitest';
import { SystemIdGenerator } from '@jobhunter/common/domain';
import { FakeModelClient } from '@jobhunter/common/models';
import type { ResumeArtifactReader } from '@jobhunter/user/ports/index';
import type { ResumeOcrEngine } from '@jobhunter/user/ocr-contracts';
import { SqliteAgentRunStore } from '@jobhunter/common/persistence/agent-runs';
import { SqliteCandidateProfileRepository } from '@jobhunter/user/persistence';
import { SqliteResumeDocumentRepository } from '@jobhunter/user/persistence/resume-document-repository';
import { SqliteResumePolishSuggestionStore } from '@jobhunter/user/persistence/resume-polish-suggestion-store';
import { makeCandidateProfile } from '@jobhunter/user/testing';

import { seedProfile } from '../fixtures/database.js';
import { testClock, testContext } from '../fixtures/tasks.js';
const documentId = '018f0000-0000-7000-8000-00000000b002';
const resumeText =
  '项目经历：Coding Agent。使用 ReAct 推理循环、MCP 工具延迟加载和上下文压缩，实现多 Agent 协作。' +
  '智能云盘项目使用 RAG、RRF 与 Reranker Fusion，提高知识检索质量。'.repeat(3);
const structuredResumeText = `求职意向
后端研发
教育经历
示例大学 | 本科 | 软件工程 | 2019.09-2023.06
项目经历
任务调度系统 | 后端负责人 | 2023.01-2023.06
- 设计任务状态机与幂等执行机制
- 实现任务失败后的指数退避重试
专业技能
编程语言：TypeScript、Python`;

function evidence(text: string, value: string): { start: number; end: number; summary: string } {
  const start = text.indexOf(value);
  if (start < 0) throw new TypeError(`Fixture evidence not found: ${value}.`);
  return { start, end: start + value.length, summary: value };
}

/** 构造测试输入或执行断言的辅助逻辑。 */
function modelOutput(request: ModelRequest): unknown {
  const parsed = request.input as { readonly extractedText: string };
  const text = parsed.extractedText;
  return {
    targetRoles: [
      { value: 'Agent 开发', confidence: 0.95, evidenceRefs: [evidence(text, 'Coding Agent')] },
    ],
    education: [],
    workExperience: [],
    projects: [
      {
        name: 'Coding Agent',
        role: null,
        startDate: null,
        endDate: null,
        highlights: [
          {
            value: '实现 ReAct 推理循环',
            confidence: 0.95,
            evidenceRefs: [evidence(text, 'ReAct')],
          },
        ],
        evidenceRefs: [evidence(text, 'Coding Agent')],
      },
    ],
    professionalSkills: [
      {
        value: '使用 ReAct 推理循环、MCP 工具延迟加载和上下文压缩。',
        confidence: 0.95,
        evidenceRefs: [evidence(text, 'ReAct 推理循环、MCP 工具延迟加载和上下文压缩')],
      },
    ],
    domains: [
      { value: '大模型应用', confidence: 0.9, evidenceRefs: [evidence(text, 'Coding Agent')] },
    ],
    yearsOfExperience: null,
    managementExperience: null,
  };
}

/** 构造测试输入或执行断言的辅助逻辑。 */
async function setup(
  model: FakeModelClient,
  options: {
    readonly image?: boolean;
    readonly text?: string;
    readonly withoutRunner?: boolean;
  } = {},
): Promise<{
  readonly handle: SqliteDatabaseHandle;
  readonly profiles: CandidateProfileService;
  readonly handler: ReturnType<typeof createResumeProfileTaskHandler>;
  readonly context: TaskHandlerContext;
}> {
  const handle = await testDatabase();
  const ids = new SystemIdGenerator();
  const clock = testClock();
  const documentText = options.text ?? resumeText;
  handle.client
    .prepare(
      `INSERT INTO entities
       (id, relative_path, media_type, sha256, byte_size, created_at, deleted_at)
       VALUES ('018f0000-0000-7000-8000-00000000b001', 'artifacts/resume-agent',
               ?, ?, ?, 1, NULL)`,
    )
    .run(options.image ? 'image/jpeg' : 'text/plain', 'd'.repeat(64), documentText.length);
  handle.client
    .prepare(
      `INSERT INTO files
       (id, kind, name, state, revision, properties_json, created_at, updated_at)
       VALUES (?, 'resume', 'resume-agent-fixture', ?, 0, '{}', 1, 1)`,
    )
    .run(documentId, options.image ? 'needs_ocr' : 'parsed');
  handle.client
    .prepare(
      `INSERT INTO file_entity_mappings
       (file_id, entity_id, version_no, parser_version, parse_status, extracted_text,
        error_summary, metadata_json, created_at)
       VALUES (?, '018f0000-0000-7000-8000-00000000b001', 1, ?, ?, ?, ?, '{}', 1)`,
    )
    .run(
      documentId,
      options.image ? 'image-needs-ocr@1' : 'utf8@1',
      options.image ? 'needs_ocr' : 'parsed',
      options.image ? null : documentText,
      options.image ? 'Resume image requires background OCR.' : null,
    );
  const profiles = new CandidateProfileService({
    repository: new SqliteCandidateProfileRepository(
      handle.client,
      new SqliteProfileDerivedDataManager(handle.client),
    ),
    clock,
    ids,
  });
  const runner = new AgentRunner({
    store: new SqliteAgentRunStore(handle.client),
    model,
    createId: () => ids.generate(),
    now: () => clock.now(),
  });
  const ocrEngine: ResumeOcrEngine = {
    recognize: () =>
      Promise.resolve({
        text: documentText,
        characterCount: documentText.length,
        engineVersion: 'fake-ocr@1',
      }),
  };
  const artifacts: ResumeArtifactReader = {
    read: () => Promise.resolve(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])),
  };
  return {
    handle,
    profiles,
    handler: createResumeProfileTaskHandler({
      ...(options.withoutRunner ? {} : { runner }),
      documents: new SqliteResumeDocumentRepository(handle.client),
      profiles,
      ...(options.image ? { ocr: { engine: ocrEngine, artifacts } } : {}),
    }),
    context: testContext(clock),
  };
}

describe('resume profile Agent pipeline', () => {
  it.each([false, true])('只传递提取正文给模型，验证证据后保存画像，使用 OCR %s', async (image) => {
    const model = new FakeModelClient([
      (request) => ({
        kind: 'output',
        output: modelOutput(request),
        usage: { inputTokens: 100, outputTokens: 80, estimatedCostMicros: 20 },
      }),
    ]);
    const { handle, profiles, handler, context } = await setup(model, { image });
    const profile = profiles.createProfile('脱敏候选人');
    const result = await handler.execute(context, {
      profileId: profile.id,
      resumeDocumentId: documentId,
      expectedCurrentVersionId: null,
    });

    expect(result.cacheHit).toBe(false);
    expect(result.extractionMethod).toBe('llm');
    expect(profiles.getCurrent(profile.id)?.effective).toMatchObject({
      targetRoles: ['Agent 开发'],
      projects: [{ name: 'Coding Agent' }],
      professionalSkills: '使用 ReAct 推理循环、MCP 工具延迟加载和上下文压缩。',
    });
    expect(model.requests[0]?.input).toEqual({ extractedText: resumeText });
    expect(Object.keys(model.requests[0] ?? {}).sort()).not.toContain('resumeDocumentId');
    const persistedRun = JSON.stringify(
      handle.client.prepare('SELECT input_hash, output_json, error_summary FROM agent_runs').get(),
    );
    expect(persistedRun).not.toContain(resumeText);
    expect(persistedRun).not.toContain('resume-agent');
    if (image)
      expect(
        handle.client
          .prepare('SELECT parse_status, parser_version FROM file_entity_mappings')
          .get(),
      ).toEqual({ parse_status: 'parsed', parser_version: 'fake-ocr@1' });
  });

  it.each([false, true])(
    '结构清晰的简历通过规则提取，不创建模型调用，使用 OCR %s',
    async (image) => {
      const model = new FakeModelClient([]);
      const { handle, profiles, handler, context } = await setup(model, {
        image,
        text: structuredResumeText,
        withoutRunner: true,
      });
      const profile = profiles.createProfile('规则提取候选人');
      const result = await handler.execute(context, {
        profileId: profile.id,
        resumeDocumentId: documentId,
        expectedCurrentVersionId: null,
      });

      expect(result).toMatchObject({
        extractionMethod: 'rules',
        agentRunId: null,
        cacheHit: false,
      });
      expect(profiles.getCurrent(profile.id)).toMatchObject({
        agentRunId: null,
        effective: {
          targetRoles: ['后端研发'],
          projects: [{ name: '任务调度系统', role: '后端负责人' }],
          professionalSkills: '编程语言包括TypeScript、Python。',
        },
      });
      expect(model.requests).toHaveLength(0);
      expect(handle.client.prepare('SELECT count(*) FROM agent_runs').pluck().get()).toBe(0);
      if (image)
        expect(
          handle.client
            .prepare('SELECT parse_status, parser_version FROM file_entity_mappings')
            .get(),
        ).toEqual({ parse_status: 'parsed', parser_version: 'fake-ocr@1' });
    },
  );

  it('does not create a profile version when output remains invalid after one repair', async () => {
    const invalid = {
      kind: 'output' as const,
      output: { skills: 'not-an-array' },
      usage: { inputTokens: 1, outputTokens: 1, estimatedCostMicros: 0 },
    };
    const { handle, profiles, handler, context } = await setup(
      new FakeModelClient([invalid, invalid]),
    );
    const profile = profiles.createProfile('候选人');
    await expect(
      handler.execute(context, {
        profileId: profile.id,
        resumeDocumentId: documentId,
        expectedCurrentVersionId: null,
      }),
    ).rejects.toMatchObject({
      category: 'validation_failed',
    } satisfies Partial<TaskExecutionError>);
    expect(handle.client.prepare('SELECT count(*) FROM profile_versions').pluck().get()).toBe(0);
    expect(handle.client.prepare('SELECT status, error_category FROM agent_runs').get()).toEqual({
      status: 'failed',
      error_category: 'schema_mismatch',
    });
  });

  it('maps model rate limits to a retryable Worker task category', async () => {
    const { profiles, handler, context } = await setup(
      new FakeModelClient([new ModelClientError('rate_limited', 'secret provider detail', true)]),
    );
    const profile = profiles.createProfile('候选人');
    await expect(
      handler.execute(context, {
        profileId: profile.id,
        resumeDocumentId: documentId,
        expectedCurrentVersionId: null,
      }),
    ).rejects.toMatchObject({
      category: 'rate_limited',
      safeSummary: '简历画像提取失败：模型请求触发限流。',
    });
  });
});

describe('resume polish Agent task', () => {
  it('sends only selected sections and persists a reviewable suggestion', async () => {
    const database = await testDatabase();
    const profileId = '018f0000-0000-7000-8000-000000000601';
    const versionId = '018f0000-0000-7000-8000-000000000602';
    const suggestionId = '018f0000-0000-7000-8000-000000000723';
    const runId = '018f0000-0000-7000-8000-000000000724';
    const profile = makeCandidateProfile({
      targetRoles: ['研发'],
      workExperience: [
        {
          organization: '示例科技',
          title: '研发实习生',
          startDate: null,
          endDate: null,
          highlights: ['维护内部平台'],
          evidence: [{ source: 'resume', quote: '维护内部平台' }],
        },
      ],
      projects: [
        {
          name: '任务调度系统',
          role: '后端开发',
          startDate: null,
          endDate: null,
          highlights: ['开发失败重试功能'],
          evidence: [{ source: 'resume', quote: '失败重试' }],
        },
      ],
    });
    const profiles = seedProfile(database.client, profile);
    const model = new FakeModelClient([
      {
        kind: 'output',
        output: {
          workExperience: null,
          projects: [['实现失败任务重试机制，减少人工处理。']],
        },
        usage: { inputTokens: 20, outputTokens: 10, estimatedCostMicros: 30 },
      },
    ]);
    const runner = new AgentRunner({
      store: new SqliteAgentRunStore(database.client),
      model,
      createId: () => runId,
      now: () => 10,
    });
    const runStore = new SqliteAgentRunStore(database.client);
    const handler = createResumePolishTaskHandler({
      runner,
      suggestions: new SqliteResumePolishSuggestionStore(database.client),
      profiles,
    });
    await expect(
      handler.execute(testContext(), {
        suggestionId,
        profileId,
        sourceVersionId: versionId,
        sections: ['projects'],
      }),
    ).resolves.toMatchObject({ suggestionId, agentRunId: runId });

    expect(model.requests[0]?.input).toMatchObject({
      targetRole: '研发',
      selectedSections: ['projects'],
      workExperience: null,
      projects: [{ name: '任务调度系统', highlights: ['开发失败重试功能'] }],
    });
    expect(runStore.get(runId)).toMatchObject({
      status: 'succeeded',
      output: null,
    });
    expect(new SqliteResumePolishSuggestionStore(database.client).get(suggestionId)).toMatchObject({
      projects: [['实现失败任务重试机制，减少人工处理。']],
    });
  });
});
