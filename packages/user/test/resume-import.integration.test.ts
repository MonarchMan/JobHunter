import { ResumeImportService } from '@jobhunter/user/profile';
import { openUserFixture, fixedClock } from './fixtures/database.js';
import { describe, expect, it } from 'vitest';
import type { SqliteDatabaseHandle } from '@jobhunter/common/persistence/connection';
import { SqliteResumeArtifactReader } from '@jobhunter/user/persistence/resume-artifact-reader';
import { SqliteResumeDocumentRepository } from '@jobhunter/user/persistence/resume-document-repository';
import { randomUUID } from 'node:crypto';
import { AgentRunner, type AgentDefinition, type ModelResponse } from '@jobhunter/common/agent';
import { FakeModelClient } from '@jobhunter/common/models';
import { SqliteAgentRunStore } from '@jobhunter/common/persistence/agent-runs';
import { resumePolishAgentDefinition, resumeProfileAgentDefinition } from '../src/resume/index.js';

// 测试只需要 JPEG 签名，不依赖用户本地的真实简历文件。
const referenceJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);

/** 使用真实文件与仓储，重复导入仅由文档服务判定。 */
async function setup(): Promise<{ handle: SqliteDatabaseHandle; service: ResumeImportService }> {
  const { handle, artifacts, ids } = await openUserFixture(0x7000);
  return {
    handle,
    service: new ResumeImportService({
      documents: new SqliteResumeDocumentRepository(handle.client),
      artifacts,
      clock: fixedClock,
      ids,
    }),
  };
}

describe('resume import persistence', () => {
  it('imports a synthetic JPEG and deduplicates both artifact and document', async () => {
    const { handle, service } = await setup();
    const bytes = referenceJpeg;
    const first = await service.import(bytes, new AbortController().signal);
    const replay = await service.import(bytes, new AbortController().signal);

    const stored = await new SqliteResumeArtifactReader(handle.client, handle.dataRoot).read(
      first.document.artifactId,
      10 * 1024 * 1024,
      new AbortController().signal,
    );
    expect(stored).toEqual(bytes);
    expect(first.deduplicated).toBe(false);
    expect(first.document.parseStatus).toBe('needs_ocr');
    expect(first.document.mediaType).toBe('image/jpeg');
    expect(first.document.extractedText).toBeNull();
    expect(replay).toMatchObject({ deduplicated: true, document: { id: first.document.id } });
    expect(handle.client.prepare('SELECT count(*) FROM entities').pluck().get()).toBe(1);
    expect(
      handle.client.prepare("SELECT count(*) FROM files WHERE kind = 'resume'").pluck().get(),
    ).toBe(1);
  });

  it('records low-quality parsing without creating an active profile version', async () => {
    const { handle, service } = await setup();
    const result = await service.import(
      new TextEncoder().encode('太短'),
      new AbortController().signal,
    );
    expect(result.document).toMatchObject({
      parseStatus: 'failed',
      extractedText: null,
      errorSummary: 'Resume contains too little readable text.',
    });
    expect(handle.client.prepare('SELECT count(*) FROM profile_versions').pluck().get()).toBe(0);
  });

  it('cancels before writing sensitive artifacts', async () => {
    const { handle, service } = await setup();
    const abort = new AbortController();
    abort.abort();
    await expect(
      service.import(new TextEncoder().encode('resume'.repeat(50)), abort.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(handle.client.prepare('SELECT count(*) FROM entities').pluck().get()).toBe(0);
  });
});

/** 同一任务重试时只可恢复通过业务校验的简历结果。 */
async function assertRepair<TInput, TOutput>(
  definition: AgentDefinition<TInput, TOutput>,
  value: TInput,
  invalid: unknown,
  corrected: unknown,
  diagnostic: string,
): Promise<void> {
  const { handle: db } = await openUserFixture(0x7000);
  const responses = [invalid, corrected].map((output): ModelResponse => ({
    kind: 'output',
    output,
    usage: { inputTokens: 1, outputTokens: 1, estimatedCostMicros: 0 },
  }));
  const model = new FakeModelClient(responses);
  const runner = new AgentRunner({
    model,
    store: new SqliteAgentRunStore(db.client),
    createId: randomUUID,
  });
  const call = {
    definition,
    value,
    signal: new AbortController().signal,
    execution: { taskId: randomUUID(), stepKey: definition.key, resourceKey: randomUUID() },
  };
  const first = await runner.runStep(call);
  expect(first.output).toEqual(definition.outputSchema.parse(corrected));
  expect(model.requests[1]?.repair?.validationSummary).toContain(diagnostic);
  const resumed = await runner.runStep(call);
  expect(resumed.cacheHit).toBe(true);
  expect(resumed.run.id).toBe(first.run.id);
  expect(model.requests).toHaveLength(2);
}

it('画像证据越界时纠正后再保存可恢复结果', async () => {
  const empty = {
    targetRoles: [],
    education: [],
    workExperience: [],
    projects: [],
    professionalSkills: [],
    domains: [],
    yearsOfExperience: null,
    managementExperience: null,
  };
  const invalid = {
    ...empty,
    targetRoles: [
      { value: '测试', confidence: 1, evidenceRefs: [{ start: 0, end: 999, summary: '目标岗位' }] },
    ],
  };
  await assertRepair(
    resumeProfileAgentDefinition,
    { extractedText: '模拟简历'.repeat(24) },
    invalid,
    empty,
    'range exceeds',
  );
});

it('润色擅自返回未选章节时纠正后再保存可恢复结果', async () => {
  const input = {
    targetRole: '研发',
    selectedSections: ['projects' as const],
    workExperience: null,
    projects: [{ name: '测试项目', role: '开发', highlights: ['实现查询'] }],
  };
  const valid = { projects: [['实现查询']], workExperience: null };
  await assertRepair(
    resumePolishAgentDefinition,
    input,
    { ...valid, workExperience: [['无依据']] },
    valid,
    'Unselected resume section',
  );
});
