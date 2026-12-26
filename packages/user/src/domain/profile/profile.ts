import { z } from 'zod';

const normalizedText = z.string().trim().min(1);
const optionalText = normalizedText.nullable();
const evidenceSchema = z
  .object({
    source: z.enum(['resume', 'manual']),
    quote: normalizedText.nullable(),
  })
  .readonly();

const datedExperience = {
  startDate: normalizedText.nullable(),
  endDate: normalizedText.nullable(),
  highlights: z.array(normalizedText),
  evidence: z.array(evidenceSchema),
};

/** 候选人项目经历的领域 Schema。 */
export const candidateProjectSchema = z
  .object({
    // 提取边界允许缺省，保存时由系统赋予身份；模型不能决定本地路径。
    id: normalizedText.optional(),
    local_path: optionalText.optional(),
    name: normalizedText,
    role: normalizedText.nullable(),
    ...datedExperience,
  })
  .readonly();

/** 领域模型的类型约束。 */
export type CandidateProject = z.infer<typeof candidateProjectSchema>;

/** 招聘平台的显式预筛条件。月薪统一按元，单边留空时不约束该边。 */
const platformFiltersSchema = z
  .object({
    blockedCompanies: z.array(normalizedText),
    excludedTitleTerms: z.array(normalizedText),
    recruitmentCategories: z.array(z.enum(['internship', 'campus', 'social'])),
    minMonthlySalary: z.number().int().nonnegative().nullable(),
    maxMonthlySalary: z.number().int().nonnegative().nullable(),
  })
  .strict()
  .refine(
    ({ minMonthlySalary, maxMonthlySalary }) =>
      minMonthlySalary === null ||
      maxMonthlySalary === null ||
      minMonthlySalary <= maxMonthlySalary,
    { path: ['maxMonthlySalary'], message: '月薪上限不能低于下限。' },
  )
  .readonly();

/** 候选人求职偏好 Schema。 */
export const candidatePreferencesSchema = z
  .object({
    locations: z.array(normalizedText),
    companySizes: z.array(z.enum(['large', 'medium', 'other'])),
    employmentTypes: z.array(normalizedText),
    excludedTerms: z.array(normalizedText),
    remoteAccepted: z.boolean().nullable(),
    platformFilters: platformFiltersSchema.optional(),
  })
  .readonly();

/** 候选人画像完整领域 Schema，负责统一默认值和文本约束。 */
export const candidateProfileSchema = z
  .object({
    // 可选对象保持旧画像兼容；身份与可用时间由用户确认，不按当前日期推测。
    matchingConstraints: z
      .object({
        targetSubfamily: optionalText,
        graduationYear: z.number().int().min(1900).max(2200).nullable(),
        studentStatus: z.enum(['student', 'graduating', 'fresh_graduate', 'graduated']).nullable(),
        internshipDaysPerWeek: z.number().int().min(1).max(7).nullable(),
        internshipMonths: z.number().min(0).max(60).nullable(),
        availableFrom: z.iso.date().nullable(),
      })
      .strict()
      .readonly()
      .optional(),
    basicInfo: z
      .object({
        name: optionalText,
        phone: optionalText,
        email: optionalText,
        location: optionalText,
        website: optionalText,
      })
      .readonly()
      .default({ name: null, phone: null, email: null, location: null, website: null }),
    targetRoles: z.array(normalizedText),
    // 具体平台搜索意向独立于职位类别；可缺省以兼容旧画像，禁止自动复制大类。
    intendedRoles: z.array(normalizedText).optional(),
    preferences: candidatePreferencesSchema,
    education: z.array(
      z
        .object({
          institution: normalizedText.nullable(),
          degree: normalizedText.nullable(),
          field: normalizedText.nullable(),
          startDate: normalizedText.nullable(),
          endDate: normalizedText.nullable(),
          evidence: z.array(evidenceSchema),
        })
        .readonly(),
    ),
    workExperience: z.array(
      z
        .object({
          organization: normalizedText.nullable(),
          title: normalizedText,
          ...datedExperience,
        })
        .readonly(),
    ),
    projects: z.array(candidateProjectSchema),
    works: z
      .array(
        z.object({ name: normalizedText, description: optionalText, url: optionalText }).readonly(),
      )
      .default([]),
    competitions: z
      .array(z.object({ name: normalizedText, award: optionalText, date: optionalText }).readonly())
      .default([]),
    certificates: z
      .array(
        z.object({ name: normalizedText, issuer: optionalText, date: optionalText }).readonly(),
      )
      .default([]),
    languages: z
      .array(z.object({ name: normalizedText, proficiency: optionalText }).readonly())
      .default([]),
    professionalSkills: optionalText.default(null),
    selfEvaluation: optionalText.default(null),
    skills: z
      .array(
        z
          .object({
            name: normalizedText,
            level: z.enum(['familiar', 'proficient', 'expert', 'uncertain']).nullable(),
            evidence: z.array(evidenceSchema),
          })
          .readonly(),
      )
      .default([]),
    domains: z.array(normalizedText),
    yearsOfExperience: z.number().nonnegative().nullable(),
    managementExperience: z.boolean().nullable(),
  })
  .readonly();

/** 领域模型的类型约束。 */
export type CandidateProfileData = z.infer<typeof candidateProfileSchema>;

/** 在领域边界校验并返回候选人画像。 */
export function parseCandidateProfile(input: unknown): CandidateProfileData {
  return candidateProfileSchema.parse(input);
}
