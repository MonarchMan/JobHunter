import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { AiSession } from '../../ports/ai-sessions.js';

type Role = AiSession['type'];
/** 系统约束仅在服务器端组装；浏览器只接收角色及其覆盖值。 */
type Defaults = Record<Role | 'system', string>;
type PromptList = Record<Role, { fallback: string; override: string | null }> & { limit: number };
const limit = 8_000;
/** 保留 Markdown 缩进，仅统一换行；null 表示跟随内置角色。 */
export const roleOverrideSchema = z
  .string()
  .max(limit)
  .refine((text) => text.trim().length > 0)
  .transform((text) => text.replace(/\r\n?/gu, '\n'))
  .nullable();
const promptChangeSchema = z
  .object({
    type: z.enum(['interview', 'chat']),
    expected: roleOverrideSchema,
    override: roleOverrideSchema,
  })
  .strict();

/** 写入须原子比对原覆盖值，避免多窗口同时修改丢失内容。 */
export interface AiPromptStore {
  read(type: Role): string | null;
  replace(type: Role, expected: string | null, value: string | null): boolean;
}

/** 源码和 dist 的层级一致，共用随包分发的只读 Markdown，路径不接受外部输入。 */
function readMarkdown(url: URL): string {
  const text = readFileSync(url, 'utf8').replace(/\r\n?/gu, '\n').trimEnd();
  if (!text.trim()) throw new Error('Missing AI prompt content.');
  return text;
}

/** 首次打开编辑器或生成时加载一次，不影响其他功能的启动。 */
function loadPrompts(): Defaults {
  return {
    system: readMarkdown(new URL('../../../src/ai/prompts/system.md', import.meta.url)),
    interview: readMarkdown(new URL('../../../src/ai/prompts/interview.md', import.meta.url)),
    chat: readMarkdown(new URL('../../../src/ai/prompts/chat.md', import.meta.url)),
  };
}

/** 只缓存内置文本，覆盖值始终以本轮开始时的持久化设置为准。 */
export class AiPromptService {
  #defaults?: Defaults;
  public constructor(private readonly store: AiPromptStore) {}

  /** 仅公开可编辑角色，不将公共约束带入编辑器。 */
  public list(): PromptList {
    const defaults = (this.#defaults ??= loadPrompts());
    return {
      limit,
      interview: { fallback: defaults.interview, override: this.store.read('interview') },
      chat: { fallback: defaults.chat, override: this.store.read('chat') },
    };
  }

  /** 显式恢复或保存与默认相同的内容时清除覆盖值。 */
  public update(input: unknown): boolean {
    const { type, expected, override } = promptChangeSchema.parse(input);
    const defaults = (this.#defaults ??= loadPrompts());
    return this.store.replace(type, expected, override === defaults[type] ? null : override);
  }

  /** 角色只替换行为描述，不替换公共约束、消息上下文或输出 Schema。 */
  public systemPrompt(type: Role): string {
    const defaults = (this.#defaults ??= loadPrompts());
    return defaults.system + '\n\n' + (this.store.read(type) ?? defaults[type]);
  }
}
