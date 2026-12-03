import {
  resumePolishSectionSchema,
  resumePolishAgentInputSchema,
  resumePolishAgentOutputSchema,
  type ResumePolishAgentInput,
  type ResumePolishAgentOutput,
} from '../contracts/resume-polish.js';
export * from '../contracts/resume-polish.js';
import { AgentRuntimeError, defineAgent } from '@jobhunter/common/agent';
import { resumePolishPrompt } from './prompts/resume-polish.js';

/** 简历润色 Agent 定义；无工具且不得新增输入中不存在的事实。 */
export const resumePolishAgentDefinition = defineAgent({
  key: resumePolishPrompt.agentKey,
  outputSchemaVersion: resumePolishPrompt.outputSchemaVersion,
  outputSchemaName: 'ResumePolishOutput',
  systemPrompt: resumePolishPrompt.text,
  inputSchema: resumePolishAgentInputSchema,
  outputSchema: resumePolishAgentOutputSchema,
  validateOutput: (output, input) => {
    const issue = polishSectionIssue(output, input);
    if (issue) throw new AgentRuntimeError('invalid_output', issue);
  },
  toolIds: [],
  limits: {
    timeoutMs: 120_000,
    maxSteps: 2,
    maxInputTokens: 32_000,
    maxOutputTokens: 8_000,
    maxEstimatedCostMicros: 300_000,
  },
});

/** 校验外部润色结果的结构及其与原始章节的对应关系。 */
export function parseResumePolishAgentOutput(
  output: unknown,
  input: ResumePolishAgentInput,
): ResumePolishAgentOutput {
  // 1、校验模型结构，再逐章节确认选择范围和条目数量没有被模型改变。
  const parsed = resumePolishAgentOutputSchema.parse(output);
  const issue = polishSectionIssue(parsed, input);
  if (issue) throw new TypeError(issue);
  return parsed;
}

/** 每个选中章节须与输入逐项对应，未选中章节须为空。 */
function polishSectionIssue(
  output: ResumePolishAgentOutput,
  input: ResumePolishAgentInput,
): string | null {
  for (const section of resumePolishSectionSchema.options) {
    const selected = input.selectedSections.includes(section);
    const source = input[section];
    const result = output[section];
    if (!selected && result !== null) {
      return `Unselected resume section returned content: ${section}`;
    }
    if (selected && (source?.length !== result?.length || source === null)) {
      return `Resume polish output does not match source section: ${section}`;
    }
  }
  return null;
}
