import { z } from 'zod';

const text = z.string().trim().min(1);

/** 职位理解结果引用的原文证据。 */
export const jobEvidenceSchema = z
  .object({
    field: z.enum(['title', 'description', 'experienceText', 'educationText']),
    quote: text.max(240),
  })
  .strict();

/** 同一种证据可以支持文本事实或最低经验年限。 */
type Fact<E extends z.ZodType, V extends z.ZodType = z.ZodString> = z.ZodObject<{
  value: V;
  evidence: z.ZodArray<E>;
}>;

/** 模型提交定位信息，业务结果保存原文，两者共享事实字段和数量约束。 */
export function jobFactsSchema<E extends z.ZodType>(
  reference: E,
): z.ZodObject<{
  requiredSkills: z.ZodArray<Fact<E>>;
  preferredSkills: z.ZodArray<Fact<E>>;
  minimumYearsExperience: z.ZodNullable<Fact<E, z.ZodNumber>>;
  seniority: z.ZodNullable<Fact<E>>;
  domains: z.ZodArray<Fact<E>>;
}> {
  const evidence = z.array(reference).min(1);
  const evidencedText = z.object({ value: text, evidence }).strict();
  return z
    .object({
      requiredSkills: z.array(evidencedText),
      preferredSkills: z.array(evidencedText),
      minimumYearsExperience: z
        .object({ value: z.number().nonnegative(), evidence })
        .strict()
        .nullable(),
      seniority: evidencedText.nullable(),
      domains: z.array(evidencedText),
    })
    .strict();
}

/** 结构化职位理解结果；拟合分与理由自 v2 起输出，v1 历史记录允许缺失。 */
export const jobUnderstandingSchema = z
  .object({
    ...jobFactsSchema(jobEvidenceSchema).shape,
    fitScore: z.number().int().min(0).max(100).optional(),
    reasons: z.array(text.max(300)).min(1).max(5).optional(),
  })
  .strict();

/** 模块使用的类型约束。 */
export type JobUnderstanding = z.infer<typeof jobUnderstandingSchema>;

/** 校验并解析职位理解结果。 */
export function parseJobUnderstanding(input: unknown): JobUnderstanding {
  return jobUnderstandingSchema.parse(input);
}
