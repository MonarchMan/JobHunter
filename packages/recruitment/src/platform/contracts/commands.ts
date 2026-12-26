import { z } from 'zod';
import {
  platformConnectionIssue,
  platformDefinitions,
  type PlatformProviderKey,
} from './catalog.js';
import { platformModes } from './definition.js';

/** 四平台只接受显式普通查询；不从实验记录或用户原标签页推断意图。 */
const platformSearchSchema = z
  .object({
    keyword: z.string().trim().min(1).max(200),
    city: z
      .string()
      .regex(/^\d{0,12}$/)
      .default(''),
  })
  .strict();
/** 任务只保存非敏感连接选择和稳定职位身份，不接受 URL、Cookie 或私有游标。 */
export const platformCommandPayloadSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('connect'),
      portFile: z.string().min(1).optional(),
      targetId: z.string().min(1).optional(),
      acquisitionMode: z.enum(platformModes).optional(),
      search: platformSearchSchema.optional(),
      profileSearch: z.literal(true).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('acquire'),
      generation: z.number().int().positive().nullable(),
      reconnect: z.literal(true).optional(),
      resumeFromTaskId: z.uuid().optional(),
      search: platformSearchSchema.optional(),
      profileSearch: z.literal(true).optional(),
      targetId: z
        .string()
        .regex(/^[\w-]{1,128}$/)
        .optional(),
    })
    .strict(),
  z.object({ action: z.literal('next'), generation: z.number().int().positive() }).strict(),
  z
    .object({
      action: z.literal('resume'),
      generation: z.number().int().positive(),
      sourceTaskId: z.uuid(),
      browserRecovered: z.literal(true),
    })
    .strict(),
  z
    .object({
      action: z.literal('detail'),
      generation: z.number().int().positive(),
      externalJobId: z.string().min(1).max(512),
    })
    .strict(),
  z.object({ action: z.literal('disconnect'), generation: z.number().int().positive() }).strict(),
]);
export type PlatformCommand = z.infer<typeof platformCommandPayloadSchema>;

/** 按任务所属平台校验连接能力，保持队列和客户端原有的负载格式。 */
export function platformCommandSchema(
  key: PlatformProviderKey,
): typeof platformCommandPayloadSchema {
  return platformCommandPayloadSchema.superRefine((command, ctx) => {
    if (
      command.action === 'acquire' &&
      command.resumeFromTaskId &&
      (!command.reconnect || !command.profileSearch || command.search || command.targetId)
    )
      ctx.addIssue({ code: 'custom', message: '断点恢复只允许显式重连原资料搜索。' });
    if (command.action === 'resume' && !platformDefinitions[key].supportsResume)
      ctx.addIssue({
        code: 'custom',
        message: `${platformDefinitions[key].label}不支持手动恢复。`,
      });
    if (command.action !== 'connect' && command.action !== 'acquire') return;
    // 1、已有代次的普通获取只复用会话，没有要校验的新连接参数。
    if (
      command.action === 'acquire' &&
      command.generation !== null &&
      !command.search &&
      !command.targetId &&
      !command.profileSearch
    )
      return;
    // 2、发布和领取均使用插件声明，在建立会话之前拒绝不支持的组合。
    const issue = platformConnectionIssue(key, command, command.profileSearch);
    if (issue) ctx.addIssue({ code: 'custom', message: issue.message });
  });
}
