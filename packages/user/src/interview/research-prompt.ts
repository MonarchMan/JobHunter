import { readPromptMarkdown, renderPromptMarkdown } from '@jobhunter/common/agent';
import {
  communityResearchBundleSchema,
  communityResearchSchemaVersion,
  experienceResearchBriefSchema,
  type ExperienceResearchBrief,
} from '@jobhunter/user/domain';
import { z } from 'zod';

/** 两种研究执行器按同一标准判断编号题覆盖与跨来源重复。 */
export const researchQuestionCoverage = readPromptMarkdown(
  import.meta.url,
  'research-question-coverage.md',
);
const researchTemplate = readPromptMarkdown(import.meta.url, 'community-research.md');

/** 为外部研究 Agent 生成严格约束的 JSON Schema。 */
export function communityResearchJsonSchema(): Readonly<Record<string, unknown>> {
  return z.toJSONSchema(communityResearchBundleSchema, {
    target: 'draft-2020-12',
    reused: 'ref',
  });
}

/** 将数组渲染为提示词中的稳定中文列表。 */
function list(values: readonly string[], empty: string): string {
  return values.length ? values.join('、') : empty;
}

/** 根据冻结的研究简报生成可交给浏览器/外部 Agent 的任务 Prompt。 */
export function renderCommunityResearchPrompt(
  briefValue: ExperienceResearchBrief,
  requestFingerprint: string,
): string {
  // 1、运行时校验简报；2、注入范围、版本与指纹；3、声明证据、去重和安全边界。
  const brief = experienceResearchBriefSchema.parse(briefValue);
  return renderPromptMarkdown(researchTemplate, {
    targetRoles: list(brief.targetRoles, '未指定'),
    companies: list(brief.companies, '不限'),
    locations: list(brief.locations, '不限'),
    levels: list(brief.levels, '不限'),
    stages: list(brief.stages, '不限'),
    dateFrom: brief.dateFrom ?? '不限',
    dateTo: brief.dateTo ?? '不限',
    language: brief.language,
    maxSources: String(brief.maxSources),
    maxQuestionsPerSource: String(brief.maxQuestionsPerSource),
    allowedDomains: list(brief.allowedDomains, '公开网页均可'),
    blockedDomains: list(brief.blockedDomains, '无额外禁止项'),
    requestFingerprint,
    communityResearchSchemaVersion,
    researchQuestionCoverage,
  });
}
