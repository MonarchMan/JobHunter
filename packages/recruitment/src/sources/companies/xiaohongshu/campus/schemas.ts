import { z } from 'zod';

/** 小红书校园招聘职位响应 Schema。 */
export const xiaohongshuCampusJobSchema = z
  .object({
    positionId: z.union([z.string().min(1), z.number().int()]),
    positionName: z.string().min(1),
    direction: z.string().trim().min(1).nullish().catch(null),
    workplace: z.string().nullable().optional(),
    duty: z.string().min(1),
    qualification: z.string().nullable().optional(),
    publishTime: z.string().nullable().optional(),
  })
  .loose();

/** 来源适配器使用的类型约束。 */
export type XiaohongshuCampusJob = z.infer<typeof xiaohongshuCampusJobSchema>;

/** 先确认业务成功与分页，单条内容交给 normalize 校验。 */
export const xiaohongshuPageSchema = z
  .object({
    success: z.literal(true),
    data: z
      .object({
        total: z.number().int().nonnegative(),
        totalPage: z.number().int().nonnegative(),
        pageNum: z.number().int().positive(),
        pageSize: z.number().int().positive(),
        list: z.array(z.unknown()),
      })
      .loose(),
  })
  .loose();

/** 线上协议抽查额外校验每条职位正文。 */
export const xiaohongshuListResponseSchema = xiaohongshuPageSchema.extend({
  data: xiaohongshuPageSchema.shape.data.extend({ list: z.array(xiaohongshuCampusJobSchema) }),
});
