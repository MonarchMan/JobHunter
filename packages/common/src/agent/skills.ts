import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { sha256 } from './canonical.js';
import type { ToolRegistry } from './tools.js';

/** 模块声明 Skill 的用途和随模块分发的 Markdown 文件位置。 */
export interface SkillDefinition {
  readonly id: string;
  readonly description: string;
  readonly file: URL;
}

/** 生成两个模型协议均可使用的工具名，供 Agent 声明与用例授权。 */
export function skillToolId(id: string): string {
  if (!/^[a-z0-9][a-z0-9_-]{0,52}$/.test(id)) throw new TypeError('Invalid skill ID.');
  return `load_skill_${id}`;
}

/** 把模块提供的 Skill 装入宿主共享工具目录，单次授权只允许读取对应正文。 */
export class SkillRegistry {
  public constructor(private readonly tools: ToolRegistry) {}

  /** 装配时固定正文，使实际交给模型的内容与恢复身份一致。 */
  public register({ id, description, file }: SkillDefinition): void {
    const key = skillToolId(id);
    if (!description.trim()) throw new TypeError(`Missing description for skill: ${id}.`);
    const instructions = readFileSync(file, 'utf8').trim();
    if (!instructions) throw new TypeError(`Empty skill: ${id}.`);
    this.tools.register({
      key,
      description: `加载 Skill 指南：${description}`,
      contentHash: sha256(instructions),
      readOnly: true,
      inputSchema: z.object({}).strict(),
      outputSchema: z.string(),
      summarizeInput: () => ({ id }),
      summarizeOutput: () => ({ id }),
      execute: () => Promise.resolve(instructions),
    });
  }
}
