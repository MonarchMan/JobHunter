import { expect, it } from 'vitest';
import { utcInstant } from '@jobhunter/common/domain';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { createAiPromptService } from '../src/server/ai-prompts.js';

it('按角色持久化提示词，防止跨窗口覆盖，并隔离公共约束和默认文本', async () => {
  const root = await createTemporaryDataRoot('ai-prompts-');
  const db = openSqliteDatabase({ dataRoot: root.path });
  try {
    const clock = { now: () => utcInstant(Date.now()) };
    const first = createAiPromptService(db.client, clock);
    const second = createAiPromptService(db.client, clock);
    const original = first.list();
    expect(original.interview.override).toBeNull();
    expect(original.chat.override).toBeNull();
    expect(original.interview.fallback).not.toContain('本地项目文件');
    const custom = '## 面试\n\n  追问向量检索。';
    const change = { type: 'interview', expected: null, override: custom } as const;
    expect(first.update(change)).toBe(true);
    expect(second.list().interview.override).toBe(custom);
    expect(second.systemPrompt('interview')).toContain('本地项目文件');
    expect(second.systemPrompt('interview')).toContain(custom);
    expect(second.systemPrompt('interview')).not.toContain(original.interview.fallback);
    expect(second.systemPrompt('chat')).toContain(original.chat.fallback);
    expect(second.update({ ...change, override: '过期修改' })).toBe(false);
    expect(second.update({ type: 'chat', expected: null, override: '  保留缩进' })).toBe(true);
    expect(first.update({ ...change, expected: custom, override: null })).toBe(true);
    expect(second.list().interview).toEqual(original.interview);
    expect(second.list().chat.override).toBe('  保留缩进');
    for (const override of ['   ', '字'.repeat(8001)]) {
      expect(() => first.update({ ...change, override })).toThrow();
    }
    expect(first.update({ ...change, override: '字'.repeat(8000) })).toBe(true);
  } finally {
    db.close();
    await root.cleanup();
  }
});
