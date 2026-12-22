import {
  AgentRuntimeError,
  defineAgent,
  readPromptMarkdown,
  renderPromptMarkdown,
  type AgentRunnerResult,
} from '@jobhunter/common/agent';
import {
  communityResearchBundleSchema,
  communityResearchSchemaVersion,
  experienceResearchBriefSchema,
  type CommunityResearchBundle,
  type ExperienceResearchBrief,
} from '@jobhunter/user/domain';
import { z } from 'zod';
import { researchQuestionCoverage } from '../interview/research-prompt.js';
import {
  verifiedBrowserResearchBundle,
  type CollectedBrowserResearchEvidence,
} from './research-browser-evidence.js';

const researchInputSchema = z.object({
  brief: experienceResearchBriefSchema,
  canSupplement: z.boolean(),
  remainingSources: z.number().int().positive(),
  searchedQueries: z.array(z.string()),
  acceptedQuestions: z.array(z.string()),
  pages: z.array(
    z.object({ sourceId: z.number().int().positive(), title: z.string(), bodyText: z.string() }),
  ),
});
const experienceSchema = communityResearchBundleSchema.shape.experiences.element
  .omit({ sourceUrl: true })
  .extend({ sourceId: z.number().int().min(1).max(20) });
const resultSchema = z
  .object({
    experiences: z.array(experienceSchema).max(100),
    warnings: communityResearchBundleSchema.shape.warnings,
    followUp: z
      .object({ gap: z.string().trim().min(1).max(500), query: z.string().trim().min(2).max(500) })
      .strict()
      .nullable(),
  })
  .strict();

/** 模型只交付本轮经历、警告与可选补搜建议。 */
export type ResearchReview = z.infer<typeof resultSchema>;

/** 两轮共享固定提取规则和输出契约，网页、简报与已收录题干通过结构化输入提供。 */
export const configuredResearchAgent = defineAgent({
  key: 'interview.community-research-configured-model',
  outputSchemaVersion: communityResearchSchemaVersion,
  outputSchemaName: 'community_research_review',
  systemPrompt: renderPromptMarkdown(
    readPromptMarkdown(import.meta.url, 'configured-research.md'),
    { researchQuestionCoverage },
  ),
  inputSchema: researchInputSchema,
  outputSchema: resultSchema,
  toolIds: [],
  limits: {
    timeoutMs: 15 * 60_000,
    maxSteps: 2,
    maxInputTokens: 300_000,
    maxOutputTokens: 32_000,
    maxEstimatedCostMicros: 2_000_000,
  },
});

/** 把当轮网页投影为模型输入；抓取轨迹留在宿主，已核验题干仅用于跨批次语义去重。 */
export function researchModelContext(
  brief: ExperienceResearchBrief,
  evidence: CollectedBrowserResearchEvidence,
  accepted: CommunityResearchBundle | null,
): z.infer<typeof researchInputSchema> {
  const value = {
    brief,
    canSupplement: evidence.canSupplement,
    remainingSources: brief.maxSources - (accepted?.sources.length ?? 0),
    searchedQueries: evidence.canSupplement
      ? evidence.trace.flatMap((entry) =>
          entry.tool === 'search' && entry.query ? [entry.query] : [],
        )
      : [],
    acceptedQuestions:
      accepted?.experiences.flatMap((experience) =>
        experience.questions.map((question) => question.text),
      ) ?? [],
    pages: evidence.pages.map(({ title, bodyText }, index) => ({
      sourceId: index + 1,
      title,
      bodyText,
    })),
  };
  if (Buffer.byteLength(JSON.stringify(value), 'utf8') > 1024 * 1024)
    throw new AgentRuntimeError('budget_exceeded', '面经研究上下文超过输入上限。');
  return value;
}

/** 用当轮来源编号绑定可信 URL 和采集时间，再以浏览记录核对每道题与非空答案。 */
export function verifiedResearchFindings(
  { output, run }: AgentRunnerResult<ResearchReview>,
  evidence: CollectedBrowserResearchEvidence,
  requestFingerprint: string,
): CommunityResearchBundle | null {
  const experiences = output.experiences.flatMap(({ sourceId, ...experience }) => {
    const page = evidence.pages[sourceId - 1];
    return page ? [{ ...experience, sourceUrl: page.finalUrl }] : [];
  });
  if (!experiences.length) return null;
  const urls = new Set(experiences.map(({ sourceUrl }) => sourceUrl));
  const dropped = output.experiences.length - experiences.length;
  return verifiedBrowserResearchBundle(
    {
      schemaVersion: communityResearchSchemaVersion,
      requestFingerprint,
      generatedAt: new Date(run.finishedAt ?? run.startedAt).toISOString(),
      sources: evidence.pages
        .filter((page) => urls.has(page.finalUrl))
        .map((page) => ({
          url: page.finalUrl,
          title: page.title,
          retrievedAt: page.retrievedAt,
          publishedAt: null,
        })),
      experiences,
      warnings: dropped
        ? [...output.warnings.slice(0, 49), `已移除 ${String(dropped)} 条无法对应本轮来源的经历。`]
        : output.warnings,
    },
    evidence.trace,
  );
}
