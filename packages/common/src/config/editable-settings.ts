import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual, parseEnv } from 'node:util';
import { z } from 'zod';
import { resolveRuntimeText, type RuntimeAppConfigInput } from './runtime-config.js';

const singleLine = z
  .string()
  .trim()
  .max(2048)
  .regex(/^[^\r\n\0]*$/);
const modelAddress = singleLine.refine((value) => {
  try {
    const url = new URL(value);
    return (
      ['https:', 'http:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
});

/** 每个分组独立保存，未提交的分组不参与写入。 */
export const runtimeSettingChange = z.discriminatedUnion('group', [
  z
    .object({
      group: z.literal('collection'),
      batches: z.number().int().min(1).max(20),
      intervalMs: z.number().int().min(0).max(60_000),
    })
    .strict(),
  z.object({ group: z.literal('browser'), browser: z.enum(['auto', 'chrome', 'edge']) }).strict(),
  z.object({ group: z.literal('worker'), concurrency: z.number().int().min(1).max(32) }).strict(),
  z
    .object({
      group: z.literal('model'),
      baseUrl: modelAddress,
      model: singleLine,
      apiKey: singleLine.optional(),
    })
    .strict(),
]);
export type RuntimeSettingChange = z.infer<typeof runtimeSettingChange>;
/** 可直接显示的本机设置错误，消息不得包含提交值。 */
export class SettingsEditError extends Error {}

/** 仅缺少文件时使用空配置；权限和 IO 错误需保留。 */
function readText(file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return '';
    throw error;
  }
}

/** 设置页只读投影，凭据字段仅提供是否已配置的标志。 */
export interface EditableSettings {
  batches: number;
  intervalMs: number;
  browser: 'auto' | 'edge' | 'chrome';
  concurrency: number;
  baseUrl: string;
  model: string;
  hasKey: boolean;
}

/** 投影可显示的当前值，不把任何凭据或整份配置交给浏览器。 */
export function readEditableSettings(input: RuntimeAppConfigInput): EditableSettings {
  const config = resolveRuntimeText(input, readText(path.join(input.workspaceRoot, '.env')));
  return {
    batches: config.platforms.batchesPerRun.value,
    intervalMs: config.platforms.requestIntervalMs.value,
    browser: config.platforms.browser?.value ?? 'auto',
    concurrency: config.worker.maxConcurrentNetworkTasks.value,
    baseUrl: modelAddress.safeParse(config.model.baseUrl.value).success
      ? config.model.baseUrl.value
      : '',
    model: config.model.modelName.value ?? '',
    hasKey: config.model.apiKey.value !== null,
  };
}

/** 同一 Web 进程内同步完成读改写；替换前验证全部未编辑字段的解析值相同。 */
export function saveEditableSettings(input: RuntimeAppConfigInput, raw: unknown): EditableSettings {
  const change = runtimeSettingChange.parse(raw);
  const file = path.join(input.workspaceRoot, '.env');
  const original = readText(file);
  const config = resolveRuntimeText(input, original);
  const edits = new Map<string, string>();
  const set = (key: string, value: string | number, current: string | number): void => {
    if (value === current) return;
    if ((input.environment ?? process.env)[key] !== undefined)
      throw new SettingsEditError('此项由启动环境指定，请在启动环境中修改。');
    edits.set(key, String(value));
  };
  switch (change.group) {
    case 'collection':
      set('PLATFORM_BATCHES_PER_RUN', change.batches, config.platforms.batchesPerRun.value);
      set(
        'PLATFORM_REQUEST_INTERVAL_MS',
        change.intervalMs,
        config.platforms.requestIntervalMs.value,
      );
      break;
    case 'worker':
      set(
        'MAX_CONCURRENT_NETWORK_TASKS',
        change.concurrency,
        config.worker.maxConcurrentNetworkTasks.value,
      );
      break;
    case 'browser':
      set('PLATFORM_BROWSER', change.browser, config.platforms.browser?.value ?? 'auto');
      break;
    case 'model': {
      const currentKey = config.model.apiKey.value?.reveal() ?? '';
      const fileModel = resolveRuntimeText(
        { workspaceRoot: input.workspaceRoot, environment: {} },
        original,
      ).model;
      // 环境可能暂时遮住文件中的地址或密钥，写回后亦须保持磁盘上的凭据配对。
      if (
        change.apiKey &&
        change.baseUrl === config.model.baseUrl.value &&
        change.baseUrl !== fileModel.baseUrl.value
      )
        throw new SettingsEditError('服务地址由启动环境覆盖，请在同一配置来源中更新地址和密钥。');
      if (
        change.baseUrl !== config.model.baseUrl.value &&
        (currentKey || fileModel.apiKey.value) &&
        (!change.apiKey || (input.environment ?? process.env).API_KEY !== undefined)
      )
        throw new SettingsEditError('更换模型服务地址时，请为新地址重新配置密钥。');
      set('BASE_URL', change.baseUrl, config.model.baseUrl.value);
      set('MODEL', change.model, config.model.modelName.value ?? '');
      if (change.apiKey) set('API_KEY', change.apiKey, currentKey);
      break;
    }
  }
  if (!edits.size) return readEditableSettings(input);
  const previous = parseEnv(original);
  const expected = { ...previous, ...Object.fromEntries(edits) };
  let next = original;
  const newline = original.includes('\r\n') ? '\r\n' : '\n';
  // 1、保留其他键、注释及换行。特殊引号或多行布局无法安全替换时拒绝保存。
  for (const [key, value] of edits) {
    const quote = ["'", '"'].find((candidate) => !value.includes(candidate));
    if (!quote) throw new SettingsEditError('配置值包含不支持的引号组合。');
    const assignment = key + '=' + quote + value + quote;
    const pattern = new RegExp('^([ \\t]*(?:export[ \\t]+)?)' + key + '[ \\t]*=[^\\r\\n]*', 'gm');
    if (pattern.test(next))
      next = next.replace(pattern, (line: string, prefix: string) => {
        const contents = line.slice(line.indexOf('=') + 1).trimStart();
        const parsed = /^(?:'[^']*'|"[^"]*"|[^'"#]*?)([ \t]*(?:#.*)?)$/.exec(contents);
        if (!parsed) throw new SettingsEditError('请在 .env 中修改多行或特殊引号的配置值。');
        return prefix + assignment + (parsed[1] ?? '');
      });
    else next += (next && !next.endsWith('\n') ? newline : '') + assignment + newline;
  }
  if (!isDeepStrictEqual({ ...parseEnv(next) }, expected))
    throw new SettingsEditError('当前 .env 使用了特殊格式，请在文件中修改这一项。');
  resolveRuntimeText(input, next);
  // 2、密钥仅进入同目录受限临时文件，成功后原子替换，失败时清理。
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temporary, next, { mode: 0o600, flag: 'wx' });
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
  return readEditableSettings(input);
}
