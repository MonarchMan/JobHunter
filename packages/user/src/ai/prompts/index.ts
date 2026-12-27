import { URL as NodeURL } from 'node:url';

import { randomUUID, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { z } from 'zod';

const name = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\r\n]+$/u);
const body = z
  .string()
  .max(8000)
  .refine((t) => !!t.trim())
  .transform((t) => t.replace(/\r\n?/gu, '\n'));
const id = z.uuid().transform((x) => x.toLowerCase());
const role = z.object({ id, name, body }).strict();
const change = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), name, body }).strict(),
  z.object({ action: z.literal('save'), id, name, body, expected: z.string() }).strict(),
  z.object({ action: z.literal('delete'), id, expected: z.string() }).strict(),
  z.object({ action: z.literal('default'), id }).strict(),
]);
/** 本地文件头只接受 id 和 name。正文不经过 YAML 或模板展开。 */
export function parseRole(source: string): z.infer<typeof role> {
  const match = /^---\n((?:[^\n]+\n){2})---\n([\s\S]*)$/u.exec(
    source.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n'),
  );
  if (!match?.[1]) throw new TypeError('Missing role header');
  const fields = Object.fromEntries(
    match[1]
      .trim()
      .split('\n')
      .map((line) => {
        const colon = line.indexOf(':');
        const value = line.slice(colon + 1).trim();
        return [line.slice(0, colon).trim(), value.startsWith('"') ? JSON.parse(value) : value];
      }),
  );
  return role.parse({ ...fields, body: match[2] });
}
/** 生成可直接复制、重命名的 Markdown 文件。 */
function roleMarkdown(item: z.infer<typeof role>): string {
  return '---\nid: ' + item.id + '\nname: ' + JSON.stringify(item.name) + '\n---\n' + item.body;
}
/** 文件路径只在存储端口内部传递。 */
export interface AiPromptStore {
  files(): { file: string; source: string }[];
  write(file: string, source: string, replace: boolean): void;
  remove(file: string): void;
  defaultId(): string | null;
  setDefault(id: string): void;
  referenced(id: string): boolean;
  legacy(key: string): string | null;
  clearLegacy(): void;
  exclusive<T>(fn: () => T): T;
}
const promptError = Symbol.for('jobhunter.user.PromptError');

/** 仅允许向客户端展示预定义的提示词错误。 */
export class PromptError extends Error {
  readonly [promptError] = true;

  /** 同一进程共享提示词服务，各路由独立打包后不共享错误构造函数。 */
  static override [Symbol.hasInstance](error: unknown): boolean {
    return error instanceof Error && promptError in error;
  }
}
/** 随包分发的模板，首次使用时复制到用户目录。 */
type Role = z.infer<typeof role>;
interface Templates {
  interview: Role;
  chat: Role;
  system: string;
}
interface Collection {
  roles: Map<string, Role & { file: string; expected: string }>;
  invalid: string[];
}
interface PromptList {
  defaultId: string;
  invalid: string[];
  items: (Role & { expected: string; fallback: string | null })[];
}
function templates(): Templates {
  const read = (name: string): string =>
    readFileSync(new NodeURL('../../../src/ai/prompts/' + name, import.meta.url), 'utf8').trimEnd();
  return {
    interview: parseRole(read('interview.md')),
    chat: parseRole(read('chat.md')),
    system: read('system.md'),
  };
}
/** 只缓存内置模板。文件编辑、改名和缺失在下次读取时生效。 */
export class AiPromptService {
  private builtin?: Templates;
  constructor(private readonly store: AiPromptStore) {}
  /** 解析整目录，重复 UUID 的所有文件都禁用，防止选择错误的正文。 */
  private scan(): Collection {
    const roles = new Map<string, z.infer<typeof role> & { file: string; expected: string }>();
    const invalid: string[] = [];
    const duplicates = new Set<string>();
    for (const { file, source } of this.store.files()) {
      try {
        const item = parseRole(source);
        const prior = roles.get(item.id);
        if (prior) {
          duplicates.add(item.id);
          invalid.push(prior.file, file);
          continue;
        }
        roles.set(item.id, {
          ...item,
          file,
          expected: createHash('sha256').update(source).digest('hex'),
        });
      } catch {
        invalid.push(file);
      }
    }
    for (const key of duplicates) roles.delete(key);
    return { roles, invalid: [...new Set(invalid)] };
  }
  /** 默认标识同时作为安装完成标记，后续不会悄悄覆盖或重建用户删除的文件。 */
  private init(): Templates {
    const defaults = (this.builtin ??= templates());
    if (!this.store.defaultId())
      this.store.exclusive(() => {
        if (this.store.defaultId()) return;
        const { roles } = this.scan();
        for (const key of ['interview', 'chat'] as const) {
          const item = defaults[key];
          const previous = this.store.legacy('ai.prompt.' + key);
          const content = previous === null ? item.body : body.parse(previous);
          const existing = roles.get(item.id);
          if (existing) {
            if (previous !== null && existing.body !== content)
              throw new PromptError('本地角色与原提示词冲突，请核对文件。');
          } else this.store.write(item.id + '.md', roleMarkdown({ ...item, body: content }), false);
        }
        this.store.setDefault(defaults.interview.id);
        this.store.clearLegacy();
      });
    return defaults;
  }
  /** 浏览器不接收文件路径或系统约束。 */
  public list(): PromptList {
    const defaults = this.init();
    const { roles, invalid } = this.scan();
    return {
      defaultId: this.store.defaultId() ?? defaults.interview.id,
      invalid,
      items: Array.from(roles.values(), ({ id, name, body, expected }) => {
        const preset = [defaults.interview, defaults.chat].find((x) => x.id === id);
        return { id, name, body, expected, fallback: preset?.body ?? null };
      }),
    };
  }
  /** 仅按 UUID 定位，更新与删除需匹配打开时的内容摘要。 */
  public update(input: unknown): boolean {
    const patch = change.parse(input);
    const defaults = this.init();
    return this.store.exclusive(() => {
      if (patch.action === 'create') {
        const id = randomUUID();
        this.store.write(id + '.md', roleMarkdown({ ...patch, id }), false);
        return true;
      }
      const current = this.scan().roles.get(patch.id);
      if (!current || ('expected' in patch && patch.expected !== current.expected)) return false;
      if (patch.action === 'default') this.store.setDefault(patch.id);
      else if (patch.action === 'delete') {
        if (
          [defaults.chat.id, defaults.interview.id, this.store.defaultId()].includes(patch.id) ||
          this.store.referenced(patch.id)
        )
          throw new PromptError('内置、默认或已有对话使用的提示词不能删除。');
        this.store.remove(current.file);
      } else this.store.write(current.file, roleMarkdown(patch), true);
      return true;
    });
  }
  /** 每轮只装配指定角色，缺失时不回落到其他角色。 */
  public systemPrompt(promptId: string): string {
    const defaults = this.init();
    const item = this.scan().roles.get(promptId);
    if (!item) throw new PromptError('提示词缺失、格式错误或 UUID 重复，请检查 prompts 目录。');
    return defaults.system + '\n\n' + item.body;
  }
}
