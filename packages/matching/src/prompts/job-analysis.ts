import { readPromptMarkdown } from '@jobhunter/common/agent';

/** 按 outputs 和 instructions 仅生成启用内容，不依赖系统最终总分。 */
export const jobAnalysisPrompt = readPromptMarkdown(import.meta.url, 'job-analysis.md');
