import {
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
  linkSync,
  lstatSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { Clock } from '@jobhunter/common/domain';
import type { SqliteDatabaseHandle } from '@jobhunter/common/persistence/connection';
import type { AiPromptStore } from '../ai/prompts/index.js';

/** 仅扫描数据目录中的普通 Markdown 文件，保存时同目录原子替换。 */
export function localAiPromptStore(
  client: SqliteDatabaseHandle['client'],
  clock: Clock,
  root: string,
): AiPromptStore {
  const dir = join(root, 'prompts');
  const key = 'ai.prompt.defaultId';
  const read = (key: string): string | null => {
    const value = client
      .prepare('SELECT value_json FROM application_settings WHERE key=?')
      .pluck()
      .get(key);
    return typeof value === 'string' ? (JSON.parse(value) as string | null) : null;
  };
  return {
    files() {
      mkdirSync(dir, { recursive: true });
      if (!lstatSync(dir).isDirectory()) throw new Error('Invalid prompts directory');
      return readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && /\.md$/iu.test(entry.name))
        .map(({ name: file }) => {
          const path = join(dir, file);
          const source = lstatSync(path).size <= 65536 ? readFileSync(path, 'utf8') : '';
          return { file, source };
        });
    },
    write(file, source, replace) {
      const temp = join(dir, randomUUID() + '.tmp');
      writeFileSync(temp, source, { flag: 'wx', mode: 0o600 });
      try {
        if (replace) {
          renameSync(temp, join(dir, file));
          return;
        }
        linkSync(temp, join(dir, file));
      } catch (error) {
        unlinkSync(temp);
        throw error;
      }
      unlinkSync(temp);
    },
    remove(file) {
      unlinkSync(join(dir, file));
    },
    defaultId: () => read(key),
    setDefault(id) {
      client
        .prepare(
          "INSERT INTO application_settings(key,value_json,schema_version,updated_at) VALUES(?,?,'1',?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at",
        )
        .run(key, JSON.stringify(id), clock.now());
    },
    referenced: (id) =>
      !!client.prepare('SELECT 1 FROM ai_sessions WHERE prompt_id=? LIMIT 1').get(id),
    legacy: read,
    clearLegacy() {
      client
        .prepare(
          "DELETE FROM application_settings WHERE key IN ('ai.prompt.chat','ai.prompt.interview')",
        )
        .run();
    },
    exclusive: (fn) => client.transaction(fn).immediate(),
  };
}
