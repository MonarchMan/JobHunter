import { createServer, type Socket } from 'node:net';
import { parseScopes, RevisionRegistry } from '../../data-revisions.js';
import { chmod, rm, mkdir } from 'node:fs/promises';
import {
  acquireTaskServiceLock,
  withTaskServiceOwnership,
  hasTaskServiceOwnership,
} from '../../persistence/task-service-lock.js';
import { taskServiceAddress } from './host-bridge-address.js';
import {
  taskServiceMaximumMessageBytes,
  taskServiceRequestSchema,
  type TaskServiceRequest,
} from './host-bridge-protocol.js';

/** 组合根注入实际队列和生命周期；common 不导入招聘、画像或匹配业务。 */
export interface TaskHostRuntime {
  run(signal: AbortSignal): Promise<void>;
  request(
    method: Exclude<TaskServiceRequest['method'], 'ping' | 'invalidate' | 'revisions'>,
    input: unknown,
  ): unknown;
  close(): Promise<void>;
}

/** 在调用者当前进程内装配调度运行时与 Next 命令桥；不创建独立调度进程。 */
export async function startTaskHostBridge(input: {
  readonly dataRoot: string;
  readonly configuration: string;
  readonly token?: string;
  readonly ownerKind?: 'web' | 'cli';
  readonly revisions?: RevisionRegistry;
  readonly createRuntime: () => TaskHostRuntime | Promise<TaskHostRuntime>;
}): Promise<{ readonly finished: Promise<void>; close(): Promise<void> } | null> {
  const address = await taskServiceAddress(input.dataRoot);
  const release = hasTaskServiceOwnership(address.dataRoot)
    ? () => undefined
    : acquireTaskServiceLock(address.dataRoot, input.ownerKind);
  if (!release) return null;
  const releaseLock = release;
  const sockets = new Set<Socket>();
  const revisions = input.revisions ?? new RevisionRegistry();
  const abort = new AbortController();
  let runtime: TaskHostRuntime | undefined;
  let closing: Promise<void> | undefined;
  let running: Promise<void> = Promise.resolve();
  // 1、仅持有排他锁的进程可以清理崩溃遗留的 socket。
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.setTimeout(5_000, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    socket.once('close', () => sockets.delete(socket));
    let buffer = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.byteLength > taskServiceMaximumMessageBytes) {
        socket.destroy();
        return;
      }
      const newline = buffer.indexOf(10);
      if (newline < 0) return;
      socket.removeAllListeners('data');
      // 2、每条连接只处理一个有界请求；业务错误不向客户端泄露原始异常。
      void (async () => {
        let request: TaskServiceRequest;
        try {
          request = taskServiceRequestSchema.parse(
            JSON.parse(buffer.subarray(0, newline).toString('utf8')),
          );
        } catch {
          socket.destroy();
          return;
        }
        // 桥只接受当前宿主的配置与凭证，生命周期仅由宿主本地控制。
        if (
          (input.token && request.token !== input.token) ||
          request.configuration !== input.configuration
        ) {
          socket.end(JSON.stringify({ id: request.id, ok: false, code: 'incompatible' }) + '\n');
          return;
        }
        try {
          let value: unknown;
          if (request.method === 'revisions') {
            // 同一连接仅等待一次变化或心跳。客户端离开时立即移除等待者。
            socket.setTimeout(25_000);
            const listener = new AbortController();
            socket.once('close', () => {
              listener.abort();
            });
            value = await revisions.wait(request.input, listener.signal);
          } else if (request.method === 'invalidate') {
            revisions.invalidate(parseScopes(request.input));
          } else if (request.method === 'ping') value = { pid: process.pid };
          else value = await requireRuntime().request(request.method, request.input);
          const response = JSON.stringify({ id: request.id, ok: true, value }) + '\n';
          if (Buffer.byteLength(response) > taskServiceMaximumMessageBytes)
            throw new Error('Response too large');
          socket.end(response);
        } catch {
          socket.end(
            JSON.stringify({ id: request.id, ok: false, code: 'operation_failed' }) + '\n',
          );
        }
      })();
    });
  });
  /** 接收请求前必须完成运行时装配。 */
  function requireRuntime(): TaskHostRuntime {
    if (!runtime) throw new Error('Task service is not ready');
    return runtime;
  }
  /** 服务停止时先撤销执行并回收运行时，最后释放单实例所有权。 */
  function close(): Promise<void> {
    return (closing ??= (async () => {
      abort.abort();
      const stopped = server.listening
        ? new Promise<void>((resolve) =>
            server.close(() => {
              resolve();
            }),
          )
        : Promise.resolve();
      for (const socket of sockets) socket.end();
      try {
        await running;
      } finally {
        try {
          await runtime?.close();
        } finally {
          for (const socket of sockets) socket.destroy();
          await stopped;
          if (process.platform !== 'win32') await rm(address.endpoint, { force: true });
          releaseLock();
        }
      }
    })());
  }
  try {
    await mkdir(address.dataRoot, { recursive: true });
    if (process.platform !== 'win32') await rm(address.endpoint, { force: true });
    runtime = await withTaskServiceOwnership(address.dataRoot, input.createRuntime);
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(address.endpoint, () => {
        server.off('error', reject);
        resolve();
      });
    });
    if (process.platform !== 'win32') await chmod(address.endpoint, 0o600);
    running = Promise.resolve().then(() => requireRuntime().run(abort.signal));
    const finished = running.then(close, async (error: unknown) => {
      // 3、关闭仍清理所有资源，错误交给进程组合根决定退出码。
      await close().catch(() => undefined);
      throw error;
    });
    return { finished, close };
  } catch (error) {
    await close().catch(() => undefined);
    throw error;
  }
}
