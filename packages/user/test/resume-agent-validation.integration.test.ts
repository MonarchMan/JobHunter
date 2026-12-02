import { randomUUID } from 'node:crypto';
import { AgentRunner, type AgentDefinition, type ModelResponse } from '@jobhunter/common/agent';
import { FakeModelClient } from '@jobhunter/common/models';
import { SqliteAgentRunStore } from '@jobhunter/common/persistence/agent-runs';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { expect, it } from 'vitest';
import { resumePolishAgentDefinition, resumeProfileAgentDefinition } from '../src/resume/index.js';

/** 同一任务重试时只可恢复通过业务校验的简历结果。 */
async function assertRepair<TInput, TOutput>(
  definition: AgentDefinition<TInput, TOutput>,
  value: TInput,
  invalid: unknown,
  corrected: unknown,
  diagnostic: string,
): Promise<void> {
  const root = await createTemporaryDataRoot('resume-agent-validation-');
  const db = openSqliteDatabase({ dataRoot: root.path });
  try {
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
  } finally {
    db.close();
    await root.cleanup();
  }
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
