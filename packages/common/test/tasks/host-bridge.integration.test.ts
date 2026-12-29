import path from 'node:path';
import type { RevisionSnapshot } from '../../src/data-revisions.js';
import { taskServiceRequestSchema } from '../../src/tasks/host/host-bridge-protocol.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveRuntimeText, SecretString } from '../../src/config/index.js';
import { taskHostConfiguration } from '../../src/tasks/host/host-client.js';
import { mkdtemp, rm, symlink, access, rename, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fork, type ChildProcess, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startTaskHostBridge } from '../../src/tasks/host/host-bridge.js';
import { requestTaskService } from '../../src/tasks/host/host-bridge-client.js';
import { setTimeout as delay } from 'node:timers/promises';
import {
  acquireTaskServiceLock,
  readTaskHostOwner,
} from '../../src/persistence/task-service-lock.js';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { openSqliteDatabase } from '../../src/persistence/connection.js';
import { createBackup, planRestoreBackup, restoreBackup } from '../../src/persistence/backup.js';
import { once } from 'node:events';

/** 模拟只响应宿主关闭信号的空闲运行时。 */
function waitForShutdown(signal: AbortSignal): Promise<void> {
  return signal.aborted
    ? Promise.resolve()
    : new Promise((resolve) => {
        signal.addEventListener(
          'abort',
          () => {
            resolve();
          },
          { once: true },
        );
      });
}
const roots: string[] = [];
const services: { close(): Promise<void>; finished: Promise<void> }[] = [];
it('页面和写接口分别加载配置模块时，宿主仍能识别相同和不同的密钥', async () => {
  const input = { workspaceRoot: tmpdir(), environment: {} };
  const settings = 'API_KEY=example-model\nGMAIL_CLIENT_SECRET=example-mail';
  const local = resolveRuntimeText(input, settings, '');
  // 模拟生产分块独立加载的类，写接口复用页面初始化的配置。
  vi.resetModules();
  const other = await import('../../src/config/index.js');
  const shared = other.resolveRuntimeText(input, settings, '');
  expect(shared.model.apiKey.value).not.toBeInstanceOf(SecretString);
  expect(taskHostConfiguration(shared)).toBe(taskHostConfiguration(local));
  for (const key of ['API_KEY', 'GMAIL_CLIENT_SECRET']) {
    const changed = other.resolveRuntimeText(
      { ...input, environment: { [key]: 'different' } },
      settings,
      '',
    );
    expect(taskHostConfiguration(changed)).not.toBe(taskHostConfiguration(local));
  }
});

it('keeps owner diagnostics separate from the authoritative process lock', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'jh-owner-'));
  roots.push(root);
  const release = acquireTaskServiceLock(root, 'web');
  if (!release) throw new Error('Expected exclusive owner');
  try {
    expect(readTaskHostOwner(root)).toMatchObject({ kind: 'web', pid: process.pid });
    const duplicate = acquireTaskServiceLock(root, 'cli');
    duplicate?.();
    expect(duplicate).toBeNull();
  } finally {
    release();
  }
  expect(readTaskHostOwner(root)).toBeNull();
});
afterEach(async () => {
  await Promise.all(
    services.splice(0).map(async (service) => {
      await service.close();
      await service.finished;
    }),
  );
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

/** 服务夹具只等待生命周期信号，不启动业务采集或模型调用。 */
async function fixture(): Promise<{
  input: { dataRoot: string; configuration: string };
  start: () => Promise<Awaited<ReturnType<typeof startTaskHostBridge>>>;
  assembled: () => number;
  closed: () => number;
}> {
  const root = await mkdtemp(path.join(tmpdir(), 'jh-service-'));
  roots.push(root);
  const input = { dataRoot: root, configuration: 'fixture-v1' };
  let assembled = 0;
  let closed = 0;
  const start = async (): Promise<Awaited<ReturnType<typeof startTaskHostBridge>>> => {
    const service = await startTaskHostBridge({
      ...input,
      createRuntime: () => {
        assembled++;
        return {
          run: waitForShutdown,
          request: (_method: string, value: unknown) => value,
          close: () => {
            closed++;
            return Promise.resolve();
          },
        };
      },
    });
    if (service) services.push(service);
    return service;
  };
  return { input, start, assembled: () => assembled, closed: () => closed };
}

describe('host command bridge lifecycle', () => {
  it('唤醒相同游标的订阅，取消等待后宿主继续服务', async () => {
    const f = await fixture();
    await f.start();
    const read = { ...f.input, method: 'revisions' as const };
    const first = (await requestTaskService(read)) as RevisionSnapshot;
    const waiting = requestTaskService({ ...read, value: first.instanceId + '.0' });
    await requestTaskService({ ...f.input, method: 'invalidate', value: ['jobs', 'jobs'] });
    await expect(waiting).resolves.toMatchObject({ serial: 1, revisions: { jobs: 1, usage: 0 } });
    const controller = new AbortController();
    const cancelled = requestTaskService({
      ...read,
      value: first.instanceId + '.1',
      signal: controller.signal,
    });
    await delay(20);
    controller.abort();
    await expect(cancelled).rejects.toThrow();
    await expect(
      requestTaskService({ ...f.input, method: 'invalidate', value: ['unknown'] }),
    ).rejects.toThrow();
    await expect(requestTaskService(read)).resolves.toMatchObject({ serial: 1 });
  });
  it('allows explicit configuration replacement only after executor cleanup releases ownership', async () => {
    const f = await fixture();
    const cleanup = Promise.withResolvers<undefined>();
    const started = Promise.withResolvers<undefined>();
    const service = await startTaskHostBridge({
      ...f.input,
      createRuntime: () => ({
        run: waitForShutdown,
        request: () => null,
        close: () => {
          started.resolve(undefined);
          return cleanup.promise;
        },
      }),
    });
    if (!service) throw new Error('Expected service');
    services.push(service);
    let stopped = false;
    const stopping = service.close().then(() => {
      stopped = true;
    });
    try {
      await started.promise;
      await delay(150);
      expect(stopped).toBe(false);
      expect(await f.start()).toBeNull();
    } finally {
      cleanup.resolve(undefined);
      await stopping;
    }
    expect(stopped).toBe(true);
    expect(await f.start()).not.toBeNull();
  });

  it('elects one process during cold startup and recovers the lock and socket after a crash', async () => {
    const f = await fixture();
    const children: ChildProcess[] = [];
    const exits: Promise<void>[] = [];
    const launch = (): Promise<{ child: ChildProcess; ready: boolean }> =>
      new Promise((resolve, reject) => {
        const child = fork(
          fileURLToPath(new URL('../fixtures/host-bridge-process.ts', import.meta.url)),
          [f.input.dataRoot],
          {
            execArgv: ['--import', 'tsx', '--conditions=development'],
            stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
          },
        );
        children.push(child);
        exits.push(
          new Promise<void>((done) => {
            child.once('exit', () => {
              done();
            });
          }),
        );
        child.once('error', reject);
        child.once('message', (message: unknown) => {
          if (!message || typeof message !== 'object' || !('ready' in message)) {
            reject(new Error('Invalid fixture readiness'));
            return;
          }
          resolve({ child, ready: message.ready === true });
        });
      });
    try {
      const candidates = await Promise.all(Array.from({ length: 4 }, launch));
      const winners = candidates.filter((candidate) => candidate.ready);
      expect(winners).toHaveLength(1);
      const winner = winners[0];
      if (!winner) throw new Error('No service owner');
      const input = { ...f.input, configuration: 'process-fixture' };
      await expect(requestTaskService({ ...input, method: 'ping' })).resolves.toEqual({
        pid: winner.child.pid,
      });
      const exited = new Promise<void>((resolve) => {
        winner.child.once('exit', () => {
          resolve();
        });
      });
      winner.child.kill('SIGKILL');
      await exited;
      const replacement = await launch();
      expect(replacement.ready).toBe(true);
      await expect(requestTaskService({ ...input, method: 'ping' })).resolves.toEqual({
        pid: replacement.child.pid,
      });
      replacement.child.send('shutdown');
      await Promise.all(exits);
    } finally {
      for (const child of children)
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await Promise.all(exits);
    }
  });
  it('assembles exactly one runtime during concurrent startup', async () => {
    const f = await fixture();
    const candidates = await Promise.all(Array.from({ length: 8 }, () => f.start()));
    expect(candidates.filter(Boolean)).toHaveLength(1);
    expect(f.assembled()).toBe(1);
    expect(
      await requestTaskService({ ...f.input, method: 'query', value: { task: 'fixture' } }),
    ).toEqual({ task: 'fixture' });
    expect(f.closed()).toBe(0);
  });

  it('shares the service across a symlink alias and rejects incompatible configuration', async () => {
    const f = await fixture();
    await f.start();
    const alias = `${f.input.dataRoot}-alias`;
    roots.push(alias);
    await symlink(f.input.dataRoot, alias, process.platform === 'win32' ? 'junction' : 'dir');
    await expect(
      requestTaskService({ ...f.input, dataRoot: alias, method: 'ping' }),
    ).resolves.toMatchObject({ pid: process.pid });
    await expect(
      requestTaskService({ ...f.input, configuration: 'different', method: 'ping' }),
    ).rejects.toMatchObject({ code: 'incompatible' });
  });

  it('does not stop the service when a client aborts and can restart after explicit shutdown', async () => {
    const f = await fixture();
    const service = await f.start();
    await expect(
      requestTaskService({ ...f.input, method: 'ping', signal: AbortSignal.abort() }),
    ).rejects.toBeDefined();
    await expect(requestTaskService({ ...f.input, method: 'ping' })).resolves.toBeDefined();
    await service?.close();
    if (!service) throw new Error('Service failed to start');
    await service.finished;
    expect(f.closed()).toBe(1);
    expect(await f.start()).not.toBeNull();
  });

  it('isolates different data roots and starts only when no compatible service exists', async () => {
    const first = await fixture();
    const second = await fixture();
    await Promise.all([first.start(), second.start()]);
    await expect(requestTaskService({ ...first.input, method: 'ping' })).resolves.toBeDefined();
    expect(first.assembled()).toBe(1);
    expect(second.assembled()).toBe(1);
  });
});

it('rejects the removed remote daemon shutdown command', () => {
  expect(
    taskServiceRequestSchema.safeParse({
      protocol: 3,
      id: '018f0000-0000-7000-8000-000000000001',
      configuration: 'fixture',
      method: 'shutdown',
    }).success,
  ).toBe(false);
});

it('keeps service startup excluded throughout restore, including the directory replacement gap', async () => {
  const root = await createTemporaryDataRoot('jobhunter-restore-service-');
  const source = openSqliteDatabase({ dataRoot: path.join(root.path, 'source') });
  const target = path.join(root.path, 'target');
  const backup = path.join(root.path, 'backup');
  const start = (): ReturnType<typeof startTaskHostBridge> =>
    startTaskHostBridge({
      dataRoot: target,
      configuration: 'fixture',
      createRuntime: () => ({
        run: waitForShutdown,
        request: () => null,
        close: () => Promise.resolve(),
      }),
    });
  let service: Awaited<ReturnType<typeof start>> | undefined;
  try {
    source.client
      .prepare("INSERT INTO application_settings VALUES('fixture','\"original\"','v1',1)")
      .run();
    await createBackup(source, backup);
    source.close();
    openSqliteDatabase({ dataRoot: target }).close();
    const plan = await planRestoreBackup(backup, target);
    service = await start();
    await expect(planRestoreBackup(backup, target)).rejects.toThrow(
      'stopping the current Web/CLI host',
    );
    await expect(restoreBackup(backup, target, plan.confirmationToken)).rejects.toThrow(
      'stopping the current Web/CLI host',
    );
    await service?.close();
    const release = acquireTaskServiceLock(target);
    if (!release) throw new Error('Expected maintenance ownership');
    const moved = path.join(root.path, 'moved');
    try {
      await rename(target, moved);
      expect(await start()).toBeNull();
      await expect(access(target)).rejects.toThrow();
      await rename(moved, target);
    } finally {
      release();
    }
    const currentPlan = await planRestoreBackup(backup, target);
    await restoreBackup(backup, target, currentPlan.confirmationToken);
    const restored = openSqliteDatabase({ dataRoot: target });
    try {
      expect(
        restored.client
          .prepare("SELECT value_json FROM application_settings WHERE key='fixture'")
          .pluck()
          .get(),
      ).toBe('"original"');
      expect(restored.client.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    } finally {
      restored.close();
    }
    service = await start();
    expect(service).not.toBeNull();
  } finally {
    await service?.close();
    source.close();
    await root.cleanup();
  }
});

it.each(['graceful', 'forced'] as const)(
  'stops all task threads and releases ownership after %s host exit',
  async (mode) => {
    const root = await createTemporaryDataRoot('jobhunter-thread-host-');
    const child = spawn(
      process.execPath,
      [
        '--conditions=development',
        '--import',
        'tsx',
        fileURLToPath(new URL('../fixtures/thread-host-main.ts', import.meta.url)),
        root.path,
      ],
      { stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true },
    );
    let errors = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      errors += chunk.toString();
    });
    const exited = new Promise<void>((resolve) => {
      child.once('exit', () => {
        resolve();
      });
    });
    try {
      const deadline = Date.now() + 75_000;
      while (Date.now() < deadline) {
        if (child.exitCode !== null) throw new Error(`Fixture failed: ${errors}`);
        if ((await readFile(path.join(root.path, 'ticks.txt'), 'utf8').catch(() => '')).length >= 2)
          break;
        await delay(25);
      }
      const identity: unknown = JSON.parse(
        await readFile(path.join(root.path, 'executor.json'), 'utf8'),
      );
      expect(identity).toMatchObject({ pid: child.pid, isMainThread: false });
      expect(identity).toHaveProperty('threadId', expect.any(Number));
      const duplicate = acquireTaskServiceLock(root.path);
      duplicate?.();
      expect(duplicate).toBeNull();
      const snapshot = once(child, 'message', { signal: AbortSignal.timeout(3000) });
      child.send('revision');
      await expect(snapshot.then(([value]) => value as unknown)).resolves.toMatchObject({
        revisions: { profiles: 1 },
      });
      if (mode === 'graceful') child.send('shutdown');
      else child.kill('SIGKILL');
      await exited;
      const count = (await readFile(path.join(root.path, 'ticks.txt'), 'utf8')).length;
      await delay(200);
      expect((await readFile(path.join(root.path, 'ticks.txt'), 'utf8')).length).toBe(count);
      const release = acquireTaskServiceLock(root.path);
      expect(release).not.toBeNull();
      release?.();
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await exited;
      await root.cleanup();
    }
  },
  90_000,
);
