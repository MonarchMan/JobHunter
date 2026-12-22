import { readPromptMarkdown, type PromptDescriptor } from '@jobhunter/common/agent';

/** 简历画像提取 Prompt；按信息块提取基础信息与经历事实，并要求模型直接补全日期。 */
export const resumeProfilePrompt: PromptDescriptor = {
  agentKey: 'resume-profile',
  outputSchemaVersion: '2026-10-30.v3.1',
  text: readPromptMarkdown(import.meta.url, 'resume-profile.md'),
};
