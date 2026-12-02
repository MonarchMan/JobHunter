import type Database from 'better-sqlite3';
import { utcInstant } from '@jobhunter/common/domain';
import { activationSchema, extensionPreferenceKey } from '../contracts/extensions.js';
import { SqliteSettingsStore } from './settings.js';
import type { Activation, ExtensionPreferences } from '../extensions/catalog.js';

/** 基于已有设置表的插件偏好仓储。只读查询不创建记录。 */
export class SqliteExtensionPreferences implements ExtensionPreferences {
  readonly #settings: SqliteSettingsStore;
  public constructor(private readonly db: Database.Database) {
    this.#settings = new SqliteSettingsStore(db);
  }

  /** 读取已校验的偏好快照。 */
  public states(): Record<string, Activation> {
    return activationSchema.parse(this.#settings.get(extensionPreferenceKey) ?? {});
  }

  /** 返回平台会话许可和失效代次。 */
  public platform(key: string): Activation {
    return this.states()['platform.' + key] ?? { enabled: true, epoch: 0 };
  }

  /** 写锁下合并单项变更，避免跨进程丢失更新或留下旧调度。 */
  public set(id: string, enabled: boolean, reconcile: () => void, enabledByDefault = true): void {
    this.db
      .transaction(() => {
        const states = this.states();
        const previous = states[id] ?? { enabled: enabledByDefault, epoch: 0 };
        if (previous.enabled === enabled) return;
        states[id] = { enabled, epoch: previous.epoch + (enabled ? 0 : 1) };
        this.#settings.set(extensionPreferenceKey, states, utcInstant(Date.now()));
        reconcile();
      })
      .immediate();
  }

  /** 根据正在执行的任务与平台连接投影停用进度，不接触浏览器。 */
  public draining(id: string, sourceIds: readonly string[]): boolean {
    if (id.startsWith('platform.'))
      return !!this.db
        .prepare(
          "SELECT 1 FROM platform_connections WHERE provider_key=? AND status<>'disconnected' UNION ALL SELECT 1 FROM tasks WHERE task_type=? AND status='running' LIMIT 1",
        )
        .get(id.slice('platform.'.length), id);
    if (!sourceIds.length) return false;
    return !!this.db
      .prepare(
        `SELECT 1 FROM tasks t WHERE t.status='running'
      AND t.task_type IN ('source.sync','source.health-check','source.job-detail')
      AND EXISTS (SELECT 1 FROM json_each(?) s WHERE s.value=json_extract(t.private_state,'$.sourceId')
        OR s.value IN (SELECT value FROM json_each(t.private_state,'$.sourceIds'))) LIMIT 1`,
      )
      .get(JSON.stringify(sourceIds));
  }
}
