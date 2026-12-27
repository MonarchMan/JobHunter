import path from 'node:path';
import { readdir, writeFile, readFile } from 'node:fs/promises';
import { describe, expect, it, onTestFinished } from 'vitest';
import { database as openFixture } from './fixtures/database.js';
import { utcInstant } from '@jobhunter/common/domain';
import { SqliteMaintenanceService } from '@jobhunter/common/operations/sqlite-maintenance-service';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { SqliteMaintenanceRepository } from '@jobhunter/common/persistence/sqlite-maintenance-repository';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import {
  isSqliteMaintenanceActive,
  isSqliteMaintenanceError,
} from '@jobhunter/common/persistence/maintenance';
import { isSqliteUnavailableError } from '@jobhunter/common/persistence/busy-error';
import {
  createSqliteMaintenanceTick,
  resolveSqliteMaintenanceCommand,
} from '@jobhunter/common/task-maintenance';
import {
  readLocalHealthSnapshot,
  sqliteDoctorCheck,
} from '@jobhunter/common/persistence/doctor-check';

/** 在真实临时数据库上运行维护并将所有次级连接绑定到当前用例。 */
async function maintenanceFixture(): Promise<{
  database: Awaited<ReturnType<typeof openFixture>>;
  maintenance: SqliteMaintenanceRepository;
}> {
  const database = await openFixture();
  const maintenance = new SqliteMaintenanceRepository(database.databasePath);
  onTestFinished(() => {
    maintenance.close();
  });
  return { database, maintenance };
}
describe('SQLite automatic maintenance infrastructure', () => {
  it('releases write protection and records failure if backup creation fails', async () => {
    const { database, maintenance } = await maintenanceFixture();

    // 1、测试目录内用普通文件模拟备份目录不可创建，不触碰真实备份。
    await writeFile(path.join(database.dataRoot, 'backups'), 'blocked');
    await expect(maintenance.maintain('vacuum', Date.now())).rejects.toThrow('failed:backup');
    expect(isSqliteMaintenanceActive(database.client)).toBe(false);
    expect(
      database.client
        .prepare("SELECT status FROM tasks WHERE task_type='maintenance.sqlite'")
        .pluck()
        .get(),
    ).toBe('failed');
    expect(database.client.pragma('integrity_check', { simple: true })).toBe('ok');
  });

  it('postpones for an upcoming schedule and for an active WAL reader', async () => {
    const { database, maintenance } = await maintenanceFixture();
    const reader = openSqliteDatabase({ dataRoot: database.dataRoot });
    onTestFinished(() => {
      reader.close();
    });
    const now = Date.now();
    database.client
      .prepare(
        `INSERT INTO application_settings(key,value_json,schema_version,updated_at)
        VALUES('task.periodic:soon',json_object('id','soon','schedule_key','soon','task_type','test','payload_json','{}',
        'cron_expression','* * * * *','timezone','UTC','enabled',1,'next_run_at',?,'created_at',0,'updated_at',0), 'task-periodic@v1',0)`,
      )
      .run(now + 30_000);
    expect(await maintenance.maintain('truncate', now)).toBe('work_pending');
    database.client.exec("DELETE FROM application_settings WHERE key GLOB 'task.periodic:*'");
    reader.client.exec('BEGIN');
    reader.client.prepare('SELECT count(*) FROM tasks').get();
    expect(await maintenance.maintain('truncate', now)).toBe('checkpoint_busy');
    expect(isSqliteMaintenanceActive(database.client)).toBe(false);
    reader.client.exec('ROLLBACK');
    expect(await maintenance.maintain('truncate', now)).toBe('succeeded');
  });

  it('protects a second connection, pauses claims and resumes after releasing the marker', async () => {
    const owner = await openFixture();
    const other = openSqliteDatabase({ dataRoot: owner.dataRoot });
    onTestFinished(() => {
      other.close();
    });
    owner.client
      .prepare('UPDATE database_maintenance SET owner_pid = ? WHERE id = 1')
      .run(process.pid);
    expect(isSqliteMaintenanceActive(other.client)).toBe(true);
    try {
      other.client
        .prepare(
          "INSERT INTO companies(id,slug,name,enabled,created_at,updated_at) VALUES('test','test','test',1,0,0)",
        )
        .run();
      throw new Error('Write unexpectedly succeeded');
    } catch (error) {
      expect(isSqliteMaintenanceError(error)).toBe(true);
      expect(isSqliteUnavailableError(new Error('wrapped', { cause: error }))).toBe(true);
    }
    expect(other.client.prepare('SELECT count(*) FROM companies').pluck().get()).toBe(0);
    expect(
      new SqliteTaskRepository(other.client).claim({
        taskType: 'source.sync',
        workerId: 'test',
        now: utcInstant(Date.now()),
        leaseDurationMsFor: () => 60_000,
      }),
    ).toBeNull();
    owner.client.exec('UPDATE database_maintenance SET owner_pid = NULL WHERE id = 1');
    other.client
      .prepare(
        "INSERT INTO companies(id,slug,name,enabled,created_at,updated_at) VALUES('test','test','test',1,0,0)",
      )
      .run();
  });

  it('postpones routine checks while a business task is running', async () => {
    const { database, maintenance } = await maintenanceFixture();

    database.client.exec(`INSERT INTO tasks(id,task_type,private_state,status,idempotency_key,
        available_at,created_at) VALUES('running','test','{}','running','running',0,0)`);
    const nextCheckAt = database.client
      .prepare('SELECT next_check_at FROM database_maintenance WHERE id = 1')
      .pluck()
      .get();
    expect(await new SqliteMaintenanceService(maintenance).check()).toBeNull();
    expect(
      database.client
        .prepare('SELECT next_check_at FROM database_maintenance WHERE id = 1')
        .pluck()
        .get(),
    ).toBe(nextCheckAt);
    expect(await maintenance.maintain('vacuum', Date.now())).toBe('work_pending');
    expect(
      database.client
        .prepare("SELECT count(*) FROM tasks WHERE task_type='maintenance.sqlite'")
        .pluck()
        .get(),
    ).toBe(0);
  });

  it('reclaims space, keeps data, and rotates only verified automatic backups', async () => {
    const { database, maintenance } = await maintenanceFixture();

    // 1、构造真实空闲页及保留数据；测试缩小阈值，生产默认仍为 64 MiB。
    database.client.exec('CREATE TABLE maintenance_fixture(id INTEGER PRIMARY KEY, body BLOB)');
    const insert = database.client.prepare(
      'INSERT INTO maintenance_fixture(body) VALUES(zeroblob(8192))',
    );
    database.client.transaction(() => {
      for (let i = 0; i < 200; i++) insert.run();
    })();
    database.client.exec('DELETE FROM maintenance_fixture WHERE id > 1');
    database.client.pragma('wal_checkpoint(TRUNCATE)');
    const before = maintenance.inspect();
    expect(before.freeBytes).toBeGreaterThan(0);
    expect(await maintenance.maintain('vacuum', Date.now())).toBe('succeeded');
    expect(maintenance.inspect().freeBytes).toBe(0);
    expect(maintenance.inspect().databaseBytes).toBeLessThan(before.databaseBytes);
    const backups = path.join(database.dataRoot, 'backups', 'sqlite-maintenance');
    await writeFile(path.join(backups, 'manual.sqlite'), 'manual');
    await maintenance.maintain('vacuum', Date.now());
    await maintenance.maintain('vacuum', Date.now());
    expect((await readdir(backups)).filter((name) => name.endsWith('.verified'))).toHaveLength(2);
    expect(await readFile(path.join(backups, 'manual.sqlite'), 'utf8')).toBe('manual');
    expect(
      database.client.prepare('SELECT length(body) FROM maintenance_fixture').pluck().get(),
    ).toBe(8192);
    expect(database.client.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(isSqliteMaintenanceActive(database.client)).toBe(false);
  });

  it('coalesces overdue checks and releases a dead process marker', async () => {
    const { database, maintenance } = await maintenanceFixture();

    database.client.exec('UPDATE database_maintenance SET owner_pid = 2147483647 WHERE id = 1');
    expect(isSqliteMaintenanceActive(database.client)).toBe(false);
    const service = new SqliteMaintenanceService(maintenance);
    expect(await service.check()).not.toBeNull();
    expect(await service.check()).toBeNull();
    expect(
      database.client.prepare('SELECT owner_pid FROM database_maintenance').pluck().get(),
    ).toBeNull();
    expect(
      database.client
        .prepare("SELECT count(*) FROM tasks WHERE task_type='maintenance.sqlite'")
        .pluck()
        .get(),
    ).toBe(0);
  });
});

describe('SQLite maintenance worker composition', () => {
  it('runs the maintenance child from TypeScript while the Worker uses source exports', () => {
    const command = resolveSqliteMaintenanceCommand();
    expect(command.arguments[0]).toMatch(/[\\/]tsx[\\/]dist[\\/]cli\.mjs$/u);
    expect(command.arguments[1]).toMatch(
      /[\\/]packages[\\/]common[\\/]src[\\/]tasks[\\/]maintenance[\\/]sqlite-maintenance-main\.ts$/u,
    );
  });

  it('passes shutdown to the actual child process and waits for it to close', async () => {
    const database = await openFixture();
    const abort = new AbortController();
    const run = createSqliteMaintenanceTick(database)(abort.signal);
    abort.abort();
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(database.client.pragma('integrity_check', { simple: true })).toBe('ok');
  });

  it('runs the matching child entry and persists one summary without creating a no-op task', async () => {
    const database = await openFixture();
    const tick = createSqliteMaintenanceTick(database);
    await tick();
    const summary = database.client
      .prepare('SELECT summary_json FROM database_maintenance')
      .pluck()
      .get();
    expect(JSON.parse(String(summary))).toMatchObject({ outcome: 'healthy' });
    await tick();
    expect(database.client.prepare('SELECT count(*) FROM tasks').pluck().get()).toBe(0);
  }, 30_000);
});

describe('SQLite doctor check', () => {
  it('checks capabilities, integrity, and the migrated schema offline', async () => {
    const handle = await openFixture();
    expect(await sqliteDoctorCheck(handle.client).run()).toMatchObject({
      status: 'healthy',
      details: { missingTables: [] },
    });
    expect(readLocalHealthSnapshot(handle.client, handle.dataRoot)).toEqual({
      tasks: { pending: 0, running: 0, failed: 0 },
      files: { referenced: 0, missing: 0 },
    });
  });

  it('reports an incomplete schema without performing migrations', async () => {
    const handle = await openFixture(false);
    expect(await sqliteDoctorCheck(handle.client).run()).toMatchObject({
      status: 'failed',
      recommendation: '运行数据库迁移后重新检查。',
    });
  });
});
