import { randomUUID } from 'node:crypto';
import { parse, stringify } from 'smol-toml';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual, parseEnv } from 'node:util';
import { z } from 'zod';
import {
  resolveRuntimeText,
  runtimeTomlPath,
  type RuntimeAppConfigInput,
} from './runtime-config.js';
import { hasConfiguredModel } from './config.js';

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

/** 模型保存和连接测试共用地址、名称和密钥的输入约束。 */
export const modelSettingsFields = z
  .object({ baseUrl: modelAddress, model: singleLine, apiKey: singleLine.optional() })
  .strict();

/** 每个分组独立保存，未提交的分组不参与写入。 */
export const runtimeSettingChange = z.discriminatedUnion('group', [
  z
    .object({
      group: z.literal('officialCollection'),
      intervalMs: z.number().int().min(0).max(60_000),
    })
    .strict(),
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
      group: z.literal('providerIntervals'),
      intervals: z
        .record(z.string().regex(/^[a-z0-9_-]+$/), z.number().int().min(0).max(60_000).nullable())
        .refine((value) => Object.keys(value).length > 0),
    })
    .strict(),
  z.object({ group: z.literal('mail'), modelMode: z.enum(['off', 'configured']) }).strict(),
  modelSettingsFields.extend({ group: z.literal('model') }),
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
  officialIntervalMs: number;
  batches: number;
  intervalMs: number;
  browser: 'auto' | 'edge' | 'chrome';
  concurrency: number;
  baseUrl: string;
  model: string;
  hasKey: boolean;
  providerIntervals: Readonly<Record<string, number>>;
  mailModelMode: 'off' | 'configured';
}

/** 投影可显示的当前值，不把任何凭据或整份配置交给浏览器。 */
export function readEditableSettings(input: RuntimeAppConfigInput): EditableSettings {
  const text = readText(path.join(input.workspaceRoot, '.env'));
  const config = resolveRuntimeText(input, text, readText(runtimeTomlPath(input, text)));
  return {
    officialIntervalMs: config.officialRequestIntervalMs.value,
    batches: config.platforms.batchesPerRun.value,
    intervalMs: config.platforms.requestIntervalMs.value,
    browser: config.platforms.browser?.value ?? 'auto',
    concurrency: config.worker.maxConcurrentNetworkTasks.value,
    baseUrl: modelAddress.safeParse(config.model.baseUrl.value).success
      ? config.model.baseUrl.value
      : '',
    model: config.model.modelName.value ?? '',
    hasKey: config.model.apiKey.value !== null,
    providerIntervals: Object.fromEntries(
      Object.entries(config.platforms.requestIntervalMsByProvider.value).filter(
        (entry): entry is [string, number] => typeof entry[1] === 'number',
      ),
    ),
    mailModelMode: config.mail.classification.modelMode.value,
  };
}

/** 同一 Web 进程内同步完成读改写；替换前验证全部未编辑字段的解析值相同。 */
export function saveEditableSettings(input: RuntimeAppConfigInput, raw: unknown): EditableSettings {
  const change = runtimeSettingChange.parse(raw);
  const envPath = path.join(input.workspaceRoot, '.env');
  const original = readText(envPath);
  const file = runtimeTomlPath(input, original);
  const toml = readText(file);
  const config = resolveRuntimeText(input, original, toml);
  const environment = input.environment ?? process.env;
  const edits: { group: string; key: string; value: string | number | null }[] = [];
  const set = (
    variable: string,
    group: string,
    key: string,
    value: string | number | null,
    current: string | number | null,
  ): void => {
    if (value === current) return;
    if (environment[variable] !== undefined)
      throw new SettingsEditError('此项由启动环境指定，请在启动环境中修改。');
    edits.push({ group, key, value });
  };
  let nextEnv = original;
  // 1、按组构造最小变更。凭据不会进入 TOML 编辑集合。
  switch (change.group) {
    case 'officialCollection':
      set(
        'OFFICIAL_REQUEST_INTERVAL_MS',
        'official',
        'requestIntervalMs',
        change.intervalMs,
        config.officialRequestIntervalMs.value,
      );
      break;
    case 'collection':
      set(
        'PLATFORM_BATCHES_PER_RUN',
        'platform',
        'batchesPerRun',
        change.batches,
        config.platforms.batchesPerRun.value,
      );
      set(
        'PLATFORM_REQUEST_INTERVAL_MS',
        'platform',
        'requestIntervalMs',
        change.intervalMs,
        config.platforms.requestIntervalMs.value,
      );
      break;
    case 'worker':
      set(
        'MAX_CONCURRENT_NETWORK_TASKS',
        'worker',
        'maxConcurrentNetworkTasks',
        change.concurrency,
        config.worker.maxConcurrentNetworkTasks.value,
      );
      break;
    case 'browser':
      set(
        'PLATFORM_BROWSER',
        'platform',
        'browser',
        change.browser,
        config.platforms.browser?.value ?? 'auto',
      );
      break;
    case 'providerIntervals':
      for (const [provider, intervalMs] of Object.entries(change.intervals)) {
        set(
          'PLATFORM_REQUEST_INTERVAL_MS_' + provider.toUpperCase(),
          'platform.requestIntervalMsByProvider',
          provider,
          intervalMs,
          config.platforms.requestIntervalMsByProvider.value[provider] ?? null,
        );
      }
      break;
    case 'mail':
      if (change.modelMode === 'configured' && !hasConfiguredModel(config.model))
        throw new SettingsEditError('请先保存有效的模型地址、名称和密钥。');
      set(
        'MAIL_MODEL_MODE',
        'mail',
        'modelMode',
        change.modelMode,
        config.mail.classification.modelMode.value,
      );
      break;
    case 'model': {
      const currentKey = config.model.apiKey.value?.reveal() ?? '';
      const disk = resolveRuntimeText(
        { workspaceRoot: input.workspaceRoot, environment: {} },
        original,
        toml,
      ).model;
      if (
        change.apiKey &&
        change.baseUrl === config.model.baseUrl.value &&
        change.baseUrl !== disk.baseUrl.value
      )
        throw new SettingsEditError('服务地址由启动环境覆盖，请在同一配置来源中更新地址和密钥。');
      if (
        change.baseUrl !== config.model.baseUrl.value &&
        (currentKey || disk.apiKey.value) &&
        (!change.apiKey || environment.API_KEY !== undefined)
      )
        throw new SettingsEditError('更换模型服务地址时，请为新地址重新配置密钥。');
      set('BASE_URL', 'model', 'baseUrl', change.baseUrl, config.model.baseUrl.value);
      set('MODEL', 'model', 'model', change.model, config.model.modelName.value ?? '');
      if (change.apiKey && change.apiKey !== currentKey) {
        if (environment.API_KEY !== undefined)
          throw new SettingsEditError('密钥由启动环境指定，请在启动环境中修改。');
        nextEnv = editCredential(original, change.apiKey);
      }
      break;
    }
  }
  // 2、校验两份快照后才写盘。更换服务时先撤下旧密钥，防止跨文件更新中断造成错配。
  const next = edits.reduce((text, edit) => editToml(text, edit.group, edit.key, edit.value), toml);
  resolveRuntimeText(input, nextEnv, next);
  const detach =
    edits.some((edit) => edit.key === 'baseUrl') &&
    !!parseEnv(original).API_KEY &&
    nextEnv !== original;
  if (detach) replaceFile(envPath, editCredential(original, ''));
  try {
    if (next !== toml) replaceFile(file, next);
    if (nextEnv !== original) replaceFile(envPath, nextEnv);
  } catch (error) {
    if (next !== toml && readText(file) === next) {
      if (toml) replaceFile(file, toml);
      else rmSync(file, { force: true });
    }
    if (detach) replaceFile(envPath, original);
    throw error;
  }
  return readEditableSettings(input);
}

/** 只编辑标准表内的单行字段，保留注释、换行和未编辑的表，拒绝有歧义的布局。 */
function editToml(text: string, group: string, key: string, value: string | number | null): string {
  const document: Record<string, unknown> = parse(text);
  let table = document;
  for (const segment of group.split('.')) {
    const nested = table[segment] ?? parse('');
    if (typeof nested !== 'object' || Array.isArray(nested))
      throw new SettingsEditError('配置分组无效。');
    table[segment] = nested;
    table = nested as Record<string, unknown>;
  }
  if (value === null) Reflect.deleteProperty(table, key);
  else Object.assign(table, { [key]: value });
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(newline);
  const assignment = value === null ? null : stringify({ [key]: value }).trim();
  const serializedKey =
    stringify({ [key]: 0 })
      .split('=')[0]
      ?.trim() ?? key;
  const start = lines.findIndex((line) => line.split('#')[0]?.trim() === '[' + group + ']');
  if (start === -1) {
    if (assignment !== null) lines.push('[' + group + ']', assignment, '');
  } else {
    let i = start + 1;
    while (i < lines.length) {
      const line = lines[i] ?? '';
      if (line.trimStart().startsWith('[')) break;
      if ([key, serializedKey].includes(line.split('=')[0]?.trim() ?? '')) {
        const match =
          /^(\s*)(?:\w+|"[^"]+"|'[^']+')\s*=\s*(?:"(?:\\.|[^"\\])*"|'[^']*'|[^#]*?)(\s*(?:#.*)?)$/.exec(
            line,
          );
        if (!match) throw new SettingsEditError('请在 config.toml 中手动修改复杂格式的字段。');
        if (assignment === null) lines.splice(i, 1);
        else lines[i] = (match[1] ?? '') + assignment + (match[2] ?? '');
        break;
      }
      i++;
    }
    if (assignment !== null && (i === lines.length || lines[i]?.trimStart().startsWith('[')))
      lines.splice(start + 1, 0, assignment);
  }
  const next = lines.join(newline);
  try {
    if (isDeepStrictEqual(parse(next), document)) return next;
  } catch {
    // 重复键、行内表或多行值不得覆盖原文件。
  }
  throw new SettingsEditError('请在 config.toml 中手动修改复杂格式的字段。');
}

/** 密钥只写入工作区 .env，不修改其他启动项。 */
function editCredential(original: string, secret: string): string {
  const edits = new Map([['API_KEY', secret]]);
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
  return next;
}

/** 通过同目录权限受限的临时文件原子替换，写入失败不保留临时副本。 */
function replaceFile(file: string, next: string): void {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temporary, next, { mode: 0o600, flag: 'wx' });
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}
