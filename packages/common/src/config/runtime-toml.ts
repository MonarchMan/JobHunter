import { parse } from 'smol-toml';
import { z } from 'zod';
import { threadPoolOptionsSchema } from '../tasks/execution/thread-pool-options.js';

/** 运行参数只允许普通值。任务类型和队列标识使用带引号的完整键。 */
const concurrency = z.record(z.string().trim().min(1), z.number().int().min(1).max(32));
const interval = z.number().int().min(0).max(60_000);
const price = z.number().nonnegative();
const level = z.enum(['debug', 'info', 'warn', 'error']);
const text = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .regex(/^[^\r\n\0]+$/);
const schema = z
  .strictObject({
    worker: z
      .strictObject({
        pollIntervalMs: z.number().int().min(100).max(60_000),
        maxConcurrentNetworkTasks: z.number().int().min(1).max(32),
        concurrency,
        queues: concurrency,
        threadPool: threadPoolOptionsSchema,
      })
      .partial(),
    official: z.strictObject({ requestIntervalMs: interval }).partial(),
    platform: z
      .strictObject({
        browser: z.enum(['auto', 'chrome', 'edge']),
        batchesPerRun: z.number().int().min(1).max(20),
        requestIntervalMs: interval,
        requestIntervalMsByProvider: z.record(z.string().regex(/^[a-z0-9_-]+$/), interval),
      })
      .partial(),
    model: z
      .strictObject({
        baseUrl: text.refine((value) => {
          const url = URL.parse(value);
          return (
            url !== null &&
            ['https:', 'http:'].includes(url.protocol) &&
            !url.username &&
            !url.password &&
            !url.search &&
            !url.hash
          );
        }),
        // 设置页允许清空模型名来停用模型调用。
        model: z.union([text, z.literal('')]),
        costCurrency: z.enum(['USD', 'CNY']),
        inputCostPerMillion: price,
        outputCostPerMillion: price,
        cacheReadCostPerMillion: price,
        cacheWriteCostPerMillion: price,
        cacheWrite1hCostPerMillion: price,
        usdToCnyRate: z.number().positive(),
      })
      .partial(),
    logging: z
      .strictObject({ level, consoleLevel: level, format: z.enum(['auto', 'pretty', 'json']) })
      .partial(),
    mail: z.strictObject({ modelMode: z.enum(['off', 'configured']) }).partial(),
  })
  .partial();

/** 已校验的本地运行参数，未声明的组和字段由配置解析器提供默认值。 */
export type RuntimeParameters = z.infer<typeof schema>;

/** 解析错误不携带原始行，避免将误填的凭据输出到终端或日志。 */
export function parseRuntimeToml(text: string): RuntimeParameters {
  let document: unknown;
  try {
    document = parse(text);
  } catch {
    throw new TypeError('config.toml 语法错误，请检查表名、引号和重复键。');
  }
  const result = schema.safeParse(document);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new TypeError(
      `config.toml 配置无效：${issue?.path.length ? issue.path.join('.') : '根表'} (${issue?.code ?? 'invalid'})`,
    );
  }
  return result.data;
}
