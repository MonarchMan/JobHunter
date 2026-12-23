import { z } from 'zod';
import { parsePublic } from '../../shared/required-json/adapter.js';

/** 三个入口均由大疆官网导航确认，实习门户虽使用 social 路由仍是独立实习站点。 */
export const djiSites = {
  intern: 'https://apply.careers.dji.com/social-recruitment/dji/168240',
  campus: 'https://apply.careers.dji.com/campus-recruitment/dji/143359',
  social: 'https://apply.careers.dji.com/social-recruitment/dji/170070',
} as const;
const jobSchema = z.object({
  id: z.uuid(),
  orgId: z.literal('dji'),
  status: z.enum(['open', 'pause', 'closed']),
  title: z.string().trim().min(1),
  jobDescription: z.string(),
  locations: z.array(
    z.object({
      cityName: z.string().optional(),
      provinceName: z.string().optional(),
      country: z.string().optional(),
    }),
  ),
  department: z.object({ name: z.string() }).nullish(),
  zhineng: z.object({ name: z.string(), id: z.int().positive().nullish().catch(null) }).nullish(),
  education: z.string().nullish(),
});
/** 浏览器仅返回职位白名单字段，禁止把官网配置和会话信息传入任务数据。 */
export function parseDjiJob(value: unknown): z.infer<typeof jobSchema> {
  return parsePublic(jobSchema, value);
}
/** 原生公开客户端已经处理响应封装，此处继续验证公司、总数与正文结构。 */
export function parseDjiPage(value: unknown): {
  records: z.infer<typeof jobSchema>[];
  total: number;
} {
  const data = parsePublic(
    z.object({
      jobStats: z.object({ orgId: z.literal('dji'), total: z.number().int().nonnegative() }),
      jobs: z.array(jobSchema),
    }),
    value,
  );
  return { records: data.jobs, total: data.jobStats.total };
}
