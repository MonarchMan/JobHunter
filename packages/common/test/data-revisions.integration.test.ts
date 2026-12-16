import { expect, it } from 'vitest';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { observeCommittedChanges } from '../src/persistence/revision-observer.js';
import { RevisionRegistry } from '../src/data-revisions.js';

it('合并提交，回滚、定时扫描和续租不通知页面', async () => {
  const root = await createTemporaryDataRoot('jobhunter-revisions-');
  const db = openSqliteDatabase({ dataRoot: root.path });
  const revisions = new RevisionRegistry();
  try {
    observeCommittedChanges(db.client, (keys) => {
      revisions.invalidate(keys);
    });
    db.client.exec(`BEGIN;
    INSERT INTO candidate_profiles VALUES('discard','回滚',1,1);
    ROLLBACK;
    INSERT INTO application_settings VALUES('task.periodic:test','{}','test',1);`);
    await Promise.resolve();
    expect(revisions.snapshot().serial).toBe(0);
    db.client.exec(`BEGIN;
    INSERT INTO candidate_profiles VALUES('profile','新建',1,1);
    UPDATE candidate_profiles SET name='修改' WHERE id='profile';
    INSERT INTO tasks(id,task_type,private_state,status,idempotency_key,available_at,created_at)
      VALUES('task','fixture','{}','pending','unique',1,1);
    COMMIT;`);
    await Promise.resolve();
    expect(revisions.snapshot()).toMatchObject({
      serial: 1,
      revisions: { profiles: 1, tasks: 1, settings: 0 },
    });
    db.client.exec("UPDATE tasks SET last_heartbeat_at=2,lease_expires_at=3 WHERE id='task'");
    await Promise.resolve();
    expect(revisions.snapshot().serial).toBe(1);
    db.client.exec("UPDATE tasks SET status='running' WHERE id='task'");
    await Promise.resolve();
    expect(revisions.snapshot().revisions.tasks).toBe(2);
    expect(
      db.client.prepare("SELECT name FROM sqlite_master WHERE name='pending_notifications'").get(),
    ).toBeUndefined();
  } finally {
    db.close();
    await root.cleanup();
  }
});
