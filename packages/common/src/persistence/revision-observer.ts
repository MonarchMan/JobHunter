import type Database from 'better-sqlite3';
import type { RevisionScope } from '../data-revisions.js';

/** 仅跟踪会改变公开投影的表。连接临时对象不进入迁移、备份或其他线程。 */
const tables: Record<RevisionScope, readonly string[]> = {
  jobs: ['jobs', 'companies', 'source_job_details'],
  matching: ['job_metadata'],
  tasks: ['tasks'],
  agents: ['agent_runs'],
  usage: ['model_requests'],
  profiles: ['candidate_profiles', 'profile_versions'],
  sources: ['job_sources', 'source_channels', 'platform_connections'],
  settings: ['application_settings'],
  extensions: ['application_settings'],
  applications: ['job_applications', 'application_events'],
};

/** 临时标记随事务回滚，微任务在同步 SQLite 调用返回后才通知。每轮每个范围只产生一次标记。 */
export function observeCommittedChanges(
  db: Database.Database,
  publish: (scopes: RevisionScope[]) => void,
): void {
  db.exec('CREATE TEMP TABLE pending_notifications(scope TEXT PRIMARY KEY) WITHOUT ROWID');
  const take = db.prepare('DELETE FROM temp.pending_notifications RETURNING scope').pluck();
  let queued = false;
  function flush(): void {
    if (!db.open) return;
    if (db.inTransaction) {
      setTimeout(flush, 20).unref();
      return;
    }
    queued = false;
    const changes = take.all() as RevisionScope[];
    if (changes.length) publish(changes);
  }
  db.function('schedule_notification', () => {
    if (!queued) {
      queued = true;
      queueMicrotask(flush);
    }
    return null;
  });
  db.exec(`CREATE TEMP TRIGGER schedule_notifications AFTER INSERT ON pending_notifications
    BEGIN SELECT schedule_notification(); END;`);
  // 1、只拼接下方固定表名和分区。2、排除仅续租和心跳的任务写入。
  const triggers: string[] = [];
  for (const [scope, names] of Object.entries(tables)) {
    for (const name of names) {
      for (const action of ['INSERT', 'UPDATE', 'DELETE']) {
        const event =
          name === 'tasks' && action === 'UPDATE'
            ? 'UPDATE OF status,public_state,cancel_requested_at,error_category,error_summary,attempt_count'
            : action;
        const row = action === 'DELETE' ? 'OLD' : 'NEW';
        const filter =
          name !== 'application_settings'
            ? ''
            : scope === 'extensions'
              ? `${row}.key = 'recruitment.extensions' AND`
              : `${row}.key <> 'recruitment.extensions' AND ${row}.key NOT GLOB 'task.periodic:*' AND`;
        triggers.push(`CREATE TEMP TRIGGER notify_${scope}_${name}_${action} AFTER ${event} ON main.${name}
          WHEN ${filter} NOT EXISTS(SELECT 1 FROM pending_notifications WHERE scope='${scope}')
          BEGIN INSERT INTO pending_notifications VALUES ('${scope}'); END;`);
      }
    }
  }
  db.exec(triggers.join('\n'));
}
