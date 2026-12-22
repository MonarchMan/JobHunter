import { readPromptMarkdown, type PromptDescriptor } from '@jobhunter/common/agent';

/** 模块使用的稳定配置或常量。 */
export const resumePolishPrompt: PromptDescriptor = {
  agentKey: 'resume-polish',
  outputSchemaVersion: '2026-08-27.v1',
  text: readPromptMarkdown(import.meta.url, 'resume-polish.md'),
};
