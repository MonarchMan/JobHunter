import { renameSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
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
    const first = createAiPromptService(db.client, clock, root.path);
    const second = createAiPromptService(db.client, clock, root.path);
    db.client
      .prepare(
        "INSERT INTO application_settings(key,value_json,schema_version,updated_at) VALUES('ai.prompt.chat',?,'1',?)",
      )
      .run(JSON.stringify('旧自定义内容'), clock.now());
    const original = first.list();
    expect(first.systemPrompt('3304c54d-a586-4e93-a6d5-f9051822c5c7')).toContain('旧自定义内容');
    expect(
      db.client.prepare("SELECT 1 FROM application_settings WHERE key='ai.prompt.chat'").get(),
    ).toBeUndefined();
    expect(original.items).toHaveLength(2);
    const initial = original.items.find((item) => item.id === original.defaultId);
    if (!initial) throw new Error('Missing default');
    expect(initial.body).not.toContain('本地项目文件');
    const custom = '## 面试\n\n  追问向量检索。';
    const change = {
      action: 'save',
      id: initial.id,
      expected: initial.expected,
      name: '新名称',
      body: custom,
    };
    expect(first.update(change)).toBe(true);
    expect(second.systemPrompt(initial.id)).toContain('本地项目文件');
    expect(second.systemPrompt(initial.id)).toContain(custom);
    expect(second.update(change)).toBe(false);
    for (const body of ['   ', '字'.repeat(8001)])
      expect(() => first.update({ ...change, body })).toThrow();
    first.update({ action: 'create', name: '测试', body: '角色正文' });
    const item = second.list().items.find((item) => item.name === '测试');
    if (!item) throw new Error('Missing item');
    const remove = { action: 'delete', id: item.id, expected: item.expected };
    db.client
      .prepare(
        "INSERT INTO ai_sessions(id,prompt_id,title,created_at,updated_at) VALUES('linked',?,'已归档',0,0)",
      )
      .run(item.id);
    expect(() => first.update(remove)).toThrow(/不能删除/u);
    const dir = join(root.path, 'prompts');
    const renamed = join(dir, 'test.md');
    renameSync(join(dir, item.id + '.md'), renamed);
    writeFileSync(renamed, readFileSync(renamed, 'utf8').replace('角色正文', '直接编辑'));
    expect(first.systemPrompt(item.id)).toContain('直接编辑');
    copyFileSync(renamed, join(dir, 'duplicate.md'));
    expect(() => second.systemPrompt(item.id)).toThrow(/UUID/u);
    expect(second.list().invalid).toHaveLength(2);
  } finally {
    db.close();
    await root.cleanup();
  }
});
