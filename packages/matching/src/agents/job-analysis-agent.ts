import { AgentOutputError, defineAgent, type AgentDefinition } from '@jobhunter/common/agent';
import { z } from 'zod';
import { candidateProfileSchema, type CandidateProfileData } from '@jobhunter/user/contracts';
import {
  jobFactsSchema,
  jobUnderstandingSchema,
  type JobUnderstanding,
} from './job-understanding.js';
import { evidenceRangeSchema, locateJobEvidence } from './job-evidence.js';
import { jobAdviceSchema } from '../contracts/job-advice.js';
import { jobAnalysisPrompt } from '../prompts/job-analysis.js';

const nullableText = z.string().trim().min(1).nullable();

// 平台筛选只服务本地采集，模型输入和任务快照均不携带屏蔽公司等规则。
const analysisPreferences = candidateProfileSchema
  .unwrap()
  .shape.preferences.unwrap()
  .omit({ platformFilters: true })
  .readonly();

/** 画像侧只传匹配判断所需的最小事实，避免把联系方式等无关内容交给模型。 */
export const profileSnapshotSchema = z
  .object({
    targetRoles: z.array(z.string().trim().min(1)),
    domains: z.array(z.string().trim().min(1)),
    yearsOfExperience: z.number().nonnegative().nullable(),
    skills: candidateProfileSchema.unwrap().shape.skills,
    professionalSkills: nullableText,
    education: candidateProfileSchema.unwrap().shape.education.optional(),
    preferences: analysisPreferences.optional(),
    matchingConstraints: candidateProfileSchema.unwrap().shape.matchingConstraints,
    ...candidateProfileSchema.unwrap().pick({
      workExperience: true,
      projects: true,
      works: true,
      competitions: true,
      certificates: true,
      languages: true,
    }).shape,
  })
  .strict();

/** 模块使用的类型约束。 */
export type ProfileSnapshot = z.infer<typeof profileSnapshotSchema>;

/** 从候选人画像提取匹配判断所需的最小事实快照。 */
export function buildProfileSnapshot(profile: CandidateProfileData): ProfileSnapshot {
  return {
    targetRoles: [...profile.targetRoles],
    domains: [...profile.domains],
    yearsOfExperience: profile.yearsOfExperience,
    skills: profile.skills,
    professionalSkills: profile.professionalSkills,
    education: profile.education,
    preferences: analysisPreferences.parse(profile.preferences),
    ...(profile.matchingConstraints ? { matchingConstraints: profile.matchingConstraints } : {}),
    workExperience: profile.workExperience,
    projects: profile.projects.map(({ id, local_path, ...facts }) => {
      void id;
      void local_path;
      return facts;
    }),
    works: profile.works,
    competitions: profile.competitions,
    certificates: profile.certificates,
    languages: profile.languages,
  };
}

/** 职位理解 Agent 输入 Schema。 */
export const jobAnalysisFactsInputSchema = z
  .object({
    title: z.string().trim().min(1),
    description: z.string().trim().min(1),
    experienceText: nullableText,
    educationText: nullableText,
    recruitmentCategory: z.enum(['social', 'campus', 'internship', 'unknown']),
    locations: z.array(z.string()).optional(),
    employmentType: nullableText.optional(),
    company: z
      .object({
        sizeCategory: z.enum(['large', 'medium', 'other']).nullable(),
        industry: nullableText,
      })
      .strict()
      .optional(),
    profile: profileSnapshotSchema,
  })
  .strict();

/** 模块使用的类型约束。 */
export type JobAnalysisFactsInput = z.infer<typeof jobAnalysisFactsInputSchema>;

/** 每个输出块有明确开关；关闭的块不要求模型生成内容。 */
export const jobAnalysisOutputSchema = z
  .object({
    understanding: jobUnderstandingSchema.omit({ fitScore: true, reasons: true }).nullable(),
    match: z
      .object({
        score: z.number().int().min(0).max(100),
        reasons: z.array(z.string().trim().min(1).max(300)).min(1).max(5),
      })
      .strict()
      .nullable(),
    advice: jobAdviceSchema
      .extend({ preparation: jobAdviceSchema.shape.preparation.max(5) })
      .nullable(),
  })
  .strict();
/** 仅模型协议使用首尾定位，任务恢复和业务存储始终使用原文。 */
const anchoredOutput = jobAnalysisOutputSchema.extend({
  understanding: jobFactsSchema(evidenceRangeSchema).nullable(),
});

/** 单一 Agent 的开关和指令均参与输入身份，避免错误复用。 */
const analysisInputSchema = jobAnalysisFactsInputSchema.extend({
  outputs: z
    .object({ understanding: z.boolean(), match: z.boolean(), advice: z.boolean() })
    .strict(),
  instructions: z.string(),
});
export const jobAnalysisAgentDefinition: AgentDefinition<
  z.infer<typeof analysisInputSchema>,
  z.infer<typeof jobAnalysisOutputSchema>
> = defineAgent({
  key: 'job-analysis',
  outputSchemaVersion: '1.0.0',
  outputSchemaName: 'JobAnalysisOutput',
  systemPrompt: jobAnalysisPrompt,
  inputSchema: analysisInputSchema,
  outputSchema: jobAnalysisOutputSchema,
  modelOutput: { schema: anchoredOutput, decode: parseJobAnalysisOutput },
  toolIds: [],
  limits: {
    timeoutMs: 240_000,
    maxSteps: 2,
    maxInputTokens: 32_000,
    maxOutputTokens: 20_000,
    maxEstimatedCostMicros: 400_000,
  },
});
/** 先确认开关与结构，再还原所有证据。任一引用不可靠时整体进入唯一一次纠正。 */
export function parseJobAnalysisOutput(
  output: unknown,
  input: z.infer<typeof analysisInputSchema>,
): z.infer<typeof jobAnalysisOutputSchema> {
  const result = anchoredOutput.parse(output);
  for (const key of ['understanding', 'match', 'advice'] as const) {
    if (input.outputs[key] !== (result[key] !== null))
      throw new AgentOutputError(
        'schema_mismatch',
        key + (input.outputs[key] ? ' 必须生成' : ' 必须为 null'),
      );
  }
  const facts = result.understanding;
  if (!facts) return { ...result, understanding: null };

  const counts = new Map<string, number>();
  const corrections: string[] = [];
  /** 路径与原始响应对应，纠正提示不包含职位正文、候选人信息或模型引用。 */
  function restore<T extends string | number>(
    fact: { value: T; evidence: z.infer<typeof evidenceRangeSchema>[] },
    path: string,
  ): { value: T; evidence: JobUnderstanding['requiredSkills'][number]['evidence'] } {
    const evidence = fact.evidence.flatMap((range, index) => {
      const match = locateJobEvidence(input[range.field], range);
      if ('issue' in match) {
        // 用户看到所有问题的分组总数，模型按具体路径纠正，限制提示长度。
        counts.set(match.issue, (counts.get(match.issue) ?? 0) + 1);
        if (corrections.length < 8)
          corrections.push(
            `understanding.${path}.evidence[${String(index)}] (${range.field}) ${match.issue}，${match.hint}`,
          );
        return [];
      }
      return [{ field: range.field, quote: match.quote }];
    });
    return { value: fact.value, evidence };
  }
  const list = (
    key: 'requiredSkills' | 'preferredSkills' | 'domains',
  ): JobUnderstanding['requiredSkills'] =>
    facts[key].map((fact, index) => restore(fact, `${key}[${String(index)}]`));
  const understanding = {
    requiredSkills: list('requiredSkills'),
    preferredSkills: list('preferredSkills'),
    minimumYearsExperience:
      facts.minimumYearsExperience &&
      restore(facts.minimumYearsExperience, 'minimumYearsExperience'),
    seniority: facts.seniority && restore(facts.seniority, 'seniority'),
    domains: list('domains'),
  };
  if (counts.size) {
    const summary = Array.from(counts, ([issue, count]) => `${String(count)} 处引用${issue}`).join(
      '，',
    );
    throw new AgentOutputError('evidence_mismatch', corrections.join('。'), summary);
  }
  return { ...result, understanding };
}
