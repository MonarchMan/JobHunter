import { assertExamples } from '../../../../scripts/test/examples.js';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PlatformError } from '@jobhunter/recruitment/platform-contracts';
import { PlatformBrowsingService } from '@jobhunter/recruitment/platform-application/platforms';
import { observePlatformWindows } from '../../src/platform/application/platform-requests.js';
import { CdpOwnedPages } from '../../src/platform/connectors/browser/cdp-owned-pages.js';
import { BossBrowserSession } from '../../src/platform/connectors/boss/boss-browser.js';
import {
  CdpConnectionManager,
  type CdpConnectionLease,
} from '../../src/platform/connectors/browser/cdp-connection.js';
import {
  BossCdpSessionProvider,
  Job51CdpSessionProvider,
} from '../../src/platform/connectors/index.js';

vi.mock('node:fs/promises', () => ({ readFile: vi.fn() }));

/** 合成浏览器命令；不接触真实页面、认证和官网请求。 */
interface Command {
  id: number;
  method: string;
  sessionId?: string;
  params: Record<string, unknown>;
}

/** 为每个 attach 分配唯一 sessionId，模拟浏览器级命令复用。 */
class MultiplexSocket extends EventTarget {
  static OPEN = 1;
  static instances: MultiplexSocket[] = [];
  static openDelay = 0;
  readyState = 0;
  readonly commands: Command[] = [];
  readonly silent = new Set<string>();
  readonly documents = new Map<string, string>();
  missingLoader = false;
  failMethod: string | undefined;
  #targets = 0;
  #sessions = 0;

  public constructor(public readonly url: string) {
    super();
    MultiplexSocket.instances.push(this);
    setTimeout(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      this.dispatchEvent(new Event('open'));
    }, MultiplexSocket.openDelay);
  }

  public send(data: string): void {
    const command = JSON.parse(data) as Command;
    this.commands.push(command);
    if (this.silent.has(command.method)) return;
    let result: unknown = {};
    switch (command.method) {
      case 'Target.createTarget':
        result = { targetId: `target-${String(++this.#targets)}` };
        break;
      case 'Target.attachToTarget':
        result = { sessionId: `session-${String(++this.#sessions)}` };
        break;
      case 'Page.navigate':
        this.documents.set(required(command.sessionId), String(command.params.url));
        result = this.missingLoader ? { frameId: 'main' } : { frameId: 'main', loaderId: 'load' };
        break;
      case 'Page.getFrameTree':
        result = {
          frameTree: {
            frame: {
              id: 'main',
              loaderId: 'load',
              url: this.documents.get(required(command.sessionId)),
            },
          },
        };
        break;
      case 'Target.closeTarget':
        result = { success: true };
        break;
      case 'Target.getTargets':
        result = {
          targetInfos: [
            { targetId: 'borrowed', type: 'page', url: 'https://www.zhipin.com/web/geek/jobs' },
          ],
        };
        break;
    }
    queueMicrotask(() => {
      this.message(
        command.method === this.failMethod
          ? { id: command.id, error: { code: -32001, message: 'synthetic failure' } }
          : { id: command.id, result },
      );
    });
  }

  /** 支持迟到、乱序响应与指定页面事件。 */
  public message(message: unknown): void {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
  }

  public close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.dispatchEvent(new Event('close'));
  }
}

const managers: CdpConnectionManager[] = [];
/** 夹具缺失应直接失败，不用非空断言掩盖测试装配错误。 */
function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing synthetic fixture');
  return value;
}
/** 每个测试显式拥有连接管理器，结束后关闭，不使用共享全局实例。 */
function manager(): CdpConnectionManager {
  const instance = new CdpConnectionManager();
  managers.push(instance);
  return instance;
}

/** 推进合成授权事件，所有后续动作仍复用同一管理器。 */
async function acquire(
  pool: CdpConnectionManager,
  portFile = '/profile/DevToolsActivePort',
): Promise<CdpConnectionLease> {
  const pending = pool.acquire(portFile, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(1);
  return pending;
}

/** 初始化每个合成样本独立使用的夹具状态。 */
function prepareExampleFixture(): void {
  vi.useFakeTimers();
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((milliseconds) => {
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort();
    }, milliseconds);
    return controller.signal;
  });
  vi.mocked(readFile).mockResolvedValue('9222\n/devtools/browser/test');
  MultiplexSocket.instances = [];
  MultiplexSocket.openDelay = 0;
  vi.stubGlobal('WebSocket', MultiplexSocket);
}
beforeEach(prepareExampleFixture);

/** 释放每个合成样本独立使用的夹具状态。 */
async function resetExampleFixture(): Promise<void> {
  for (const socket of MultiplexSocket.instances) socket.silent.clear();
  const closed = Promise.all(managers.splice(0).map((pool) => pool.close()));
  await vi.advanceTimersByTimeAsync(10_001);
  await closed;
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
}
afterEach(resetExampleFixture);

/** 在同一用例的相邻样本间重建浏览器夹具。 */
async function restartExampleFixture(): Promise<void> {
  await resetExampleFixture();
  prepareExampleFixture();
}

it('同端点四个并发租约只建立一个 Socket，命令乱序响应和页面事件不串流', async () => {
  const pool = manager();
  const pending = Promise.all(
    Array.from({ length: 4 }, () =>
      pool.acquire('/profile/DevToolsActivePort', new AbortController().signal),
    ),
  );
  await vi.advanceTimersByTimeAsync(1);
  const leases = await pending;
  expect(MultiplexSocket.instances).toHaveLength(1);
  const socket = required(MultiplexSocket.instances[0]);
  const observers = leases.map((lease) => {
    const observer = vi.fn();
    lease.observe(observer);
    return observer;
  });
  const attached = (await Promise.all(
    leases.map((lease, index) =>
      lease.call(
        'Target.attachToTarget',
        { targetId: `page-${String(index)}`, flatten: true },
        undefined,
        new AbortController().signal,
      ),
    ),
  )) as { sessionId: string }[];
  socket.silent.add('Runtime.evaluate');
  const reads = leases.map((lease, index) =>
    lease.call(
      'Runtime.evaluate',
      {},
      required(attached[index]).sessionId,
      new AbortController().signal,
    ),
  );
  const commands = socket.commands.filter((command) => command.method === 'Runtime.evaluate');
  for (const [index, command] of [...commands.entries()].reverse())
    socket.message({ id: command.id, result: index });
  expect(await Promise.all(reads)).toEqual([0, 1, 2, 3]);
  for (const [index, session] of attached.entries()) {
    socket.message({
      sessionId: session.sessionId,
      method: 'Network.requestWillBeSent',
      params: { index },
    });
    expect(observers[index]).toHaveBeenCalledTimes(1);
  }
  expect(observers.every((observer) => observer.mock.calls.length === 1)).toBe(true);
  expect(new Set(socket.commands.map((command) => command.id)).size).toBe(socket.commands.length);
  await expect(
    required(leases[0]).call(
      'Runtime.evaluate',
      {},
      required(attached[1]).sessionId,
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ category: 'session_unavailable' });
  await expect(
    required(leases[0]).call(
      'Target.detachFromTarget',
      { sessionId: required(attached[1]).sessionId },
      undefined,
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ category: 'session_unavailable' });
});

assertExamples(['blank', 'verification', 'other', 'cancelled'], restartExampleFixture)(
  '缺少导航回执时只关闭仍然空白的自建页 %s',
  async (mode) => {
    const pool = manager();
    const lease = await acquire(pool);
    const socket = required(MultiplexSocket.instances[0]);
    const signal = new AbortController().signal;
    const pages = new CdpOwnedPages(pool, lease);
    pages.add('created');
    const { sessionId } = (await pages.call(
      'Target.attachToTarget',
      { targetId: 'created', flatten: true },
      undefined,
      signal,
    )) as { sessionId: string };
    socket.missingLoader = true;
    if (mode === 'cancelled') socket.silent.add('Page.navigate');
    const operation = new AbortController();
    const navigation = pages.call(
      'Page.navigate',
      { url: 'https://example.com/list' },
      sessionId,
      operation.signal,
    );
    if (mode === 'cancelled') {
      operation.abort();
      await expect(navigation).rejects.toThrow('session_unavailable');
    } else await navigation;
    socket.documents.set(
      sessionId,
      mode === 'blank'
        ? 'about:blank'
        : mode === 'verification'
          ? 'https://example.com/security'
          : 'https://example.com/other',
    );
    await pages.cleanup();
    expect(socket.commands.some(({ method }) => method === 'Page.getFrameTree')).toBe(true);
    expect(socket.commands.some(({ method }) => method === 'Target.closeTarget')).toBe(
      mode === 'blank',
    );
    expect(lease.available).toBe(true);
  },
);

it('跨平台和 BOSS 两个关键词共用连接，单页断开及初始化失败不影响其他页', async () => {
  const connections = manager();
  const boss = new BossCdpSessionProvider({ connections });
  const job51 = new Job51CdpSessionProvider({ connections });
  const pending = Promise.all([
    boss.connect({ search: { keyword: '后端开发', city: '' } }, new AbortController().signal),
    boss.connect({ search: { keyword: '算法工程师', city: '' } }, new AbortController().signal),
    job51.connect({}, new AbortController().signal),
  ]);
  await vi.advanceTimersByTimeAsync(1);
  const sessions = await pending;
  const socket = required(MultiplexSocket.instances[0]);
  expect(MultiplexSocket.instances).toHaveLength(1);
  const disconnected = vi.fn();
  sessions[2].onDisconnected?.(disconnected);
  expect(
    socket.commands.filter((command) => command.method === 'Target.createTarget'),
  ).toHaveLength(3);
  sessions[0].disconnect();
  await vi.advanceTimersByTimeAsync(1);
  expect(
    socket.commands
      .filter((command) => command.method === 'Target.closeTarget')
      .map((command) => command.params.targetId),
  ).toEqual(['target-1']);
  expect(socket.readyState).toBe(1);
  expect(disconnected).not.toHaveBeenCalled();
  socket.failMethod = 'Network.enable';
  await expect(job51.connect({}, new AbortController().signal)).rejects.toMatchObject({
    category: 'session_unavailable',
  });
  expect(
    socket.commands
      .filter((command) => command.method === 'Target.closeTarget')
      .map((command) => command.params.targetId),
  ).toEqual(['target-1', 'target-4']);
  expect(disconnected).not.toHaveBeenCalled();
  expect(socket.readyState).toBe(1);
  expect(
    socket.commands.some((command) =>
      ['Page.reload', 'Page.bringToFront', 'Browser.close'].includes(command.method),
    ),
  ).toBe(false);
  await connections.close();
  expect(socket.readyState).toBe(3);
  expect(socket.commands.filter((command) => command.method === 'Target.closeTarget')).toHaveLength(
    4,
  );
});

it('资料获取从任务到 CDP 自动回收窗口，下一轮遇到验证只移交对应页面', async () => {
  const connections = manager();
  const signal = new AbortController().signal;
  let generation = 0;
  const setStatus = vi.fn();
  const service = new PlatformBrowsingService(
    new BossCdpSessionProvider({ connections }),
    {
      generation: () => generation,
      reset: () => ++generation,
      setStatus,
      recordProgress: vi.fn(),
      save: vi.fn(),
    },
    Date.now,
    { plan: () => ({ profileVersionId: 'profile', keywords: ['研发', '测试'] }) },
  );
  const end = { candidates: [], hasMore: false };
  const failure = new PlatformError('access_blocked', 37, 'verification_required');
  vi.spyOn(BossBrowserSession.prototype, 'readNext')
    .mockResolvedValueOnce(end)
    .mockResolvedValueOnce(end)
    .mockResolvedValueOnce(end)
    .mockRejectedValueOnce(failure);
  // 1、末页返回前完成两个窗口的清理，保留同一条调试连接。
  const first = service.execute(
    { action: 'acquire', generation, profileSearch: true },
    'one',
    signal,
  );
  await vi.advanceTimersByTimeAsync(1);
  await expect(first).resolves.toMatchObject({ hasMore: false });
  const socket = required(MultiplexSocket.instances[0]);
  const closed = (): unknown[] =>
    socket.commands
      .filter((command) => command.method === 'Target.closeTarget')
      .map((command) => command.params.targetId);
  expect(closed()).toEqual(['target-1', 'target-2']);
  expect(setStatus).toHaveBeenLastCalledWith(1, 'disconnected', expect.any(Number));
  // 2、第二轮的第二个关键词验证失败，调用方无需手动释放页面。
  await expect(
    service.execute({ action: 'acquire', generation, profileSearch: true }, 'two', signal),
  ).rejects.toBe(failure);
  expect(closed()).toEqual(['target-1', 'target-2', 'target-3']);
  expect(setStatus).toHaveBeenLastCalledWith(2, 'access_blocked', expect.any(Number));
  expect(MultiplexSocket.instances).toHaveLength(1);
  expect(socket.readyState).toBe(1);
  service.close();
});

it('整轮释放只留下触发验证的关键词页，解绑借用页并为下一轮保留授权', async () => {
  const connections = manager();
  const provider = new BossCdpSessionProvider({ connections });
  const signal = new AbortController().signal;
  const pending = provider.connect({ search: { keyword: '开发', city: '' } }, signal);
  await vi.advanceTimersByTimeAsync(1);
  const first = await pending;
  const second = await provider.connect({ search: { keyword: '测试', city: '' } }, signal);
  const borrowed = await provider.connect({ targetId: 'borrowed' }, signal);
  const socket = required(MultiplexSocket.instances[0]);
  const closed = (): unknown[] =>
    socket.commands
      .filter((command) => command.method === 'Target.closeTarget')
      .map((command) => command.params.targetId);
  // 1、只有第二个关键词触发安全验证；向其他租约传入同一个错误不能误留其窗口。
  const failure = new PlatformError('access_blocked', 37, 'security_check');
  vi.spyOn(BossBrowserSession.prototype, 'readNext').mockRejectedValueOnce(failure);
  await expect(second.readNext(signal)).rejects.toBe(failure);
  await Promise.all([
    first.release?.(failure),
    second.release?.(failure),
    borrowed.release?.(failure),
  ]);
  expect(closed()).toEqual(['target-1']);
  expect(
    socket.commands.filter((command) => command.method === 'Target.detachFromTarget'),
  ).toHaveLength(3);
  // 2、重复释放和 Worker 清理均不能重新控制已交给用户的窗口。
  second.disconnect();
  const next = await provider.connect({}, signal);
  await next.release?.();
  expect(MultiplexSocket.instances).toHaveLength(1);
  expect(socket.readyState).toBe(1);
  await connections.close();
  expect(closed()).toEqual(['target-1', 'target-3']);
});

assertExamples(
  [
    ['access_blocked', 'access_blocked'],
    ['rate_limited', 'rate_limited'],
    ['session_unavailable', 'login_required'],
    ['network_error', 'request_timeout'],
    ['cancelled', null],
  ] as const,
  restartExampleFixture,
)('普通终止 %s %s 必须清理窗口并保留调试连接', async (category, reason) => {
  const connections = manager();
  const signal = new AbortController().signal;
  const pending = new BossCdpSessionProvider({ connections }).connect({}, signal);
  await vi.advanceTimersByTimeAsync(1);
  const session = await pending;
  const failure =
    category === 'cancelled'
      ? new DOMException('cancelled', 'AbortError')
      : new PlatformError(category, category === 'access_blocked' ? 403 : null, reason);
  vi.spyOn(BossBrowserSession.prototype, 'readNext').mockRejectedValueOnce(failure);
  await expect(session.readNext(signal)).rejects.toBe(failure);
  await session.release?.(failure);
  const socket = required(MultiplexSocket.instances[0]);
  expect(socket.commands.filter((command) => command.method === 'Target.closeTarget')).toHaveLength(
    1,
  );
  expect(socket.readyState).toBe(1);
});

it('借用页断开只 detach，全部租约释放后下一次连接仍复用授权 Socket', async () => {
  const connections = manager();
  const pending = new BossCdpSessionProvider({ connections }).connect(
    { targetId: 'borrowed' },
    new AbortController().signal,
  );
  await vi.advanceTimersByTimeAsync(1);
  (await pending).disconnect();
  await vi.advanceTimersByTimeAsync(1);
  const socket = required(MultiplexSocket.instances[0]);
  expect(
    socket.commands.filter((command) => command.method === 'Target.detachFromTarget'),
  ).toHaveLength(1);
  expect(socket.commands.some((command) => command.method === 'Target.closeTarget')).toBe(false);
  const lease = await acquire(connections);
  expect(MultiplexSocket.instances).toHaveLength(1);
  await lease.call('Target.getTargets', {}, undefined, new AbortController().signal);
  expect(socket.readyState).toBe(1);
});

it('取消一个授权等待者不影响其他等待者，全部取消才关闭未授权连接', async () => {
  MultiplexSocket.openDelay = 30_000;
  const pool = manager(),
    first = new AbortController(),
    second = new AbortController();
  const a = pool
    .acquire('/profile/DevToolsActivePort', first.signal)
    .catch((error: unknown) => error);
  const b = pool.acquire('/profile/DevToolsActivePort', second.signal);
  await vi.advanceTimersByTimeAsync(1);
  first.abort();
  expect(await a).toMatchObject({ category: 'session_unavailable' });
  expect(required(MultiplexSocket.instances[0]).readyState).toBe(0);
  await vi.advanceTimersByTimeAsync(30_000);
  expect((await b).available).toBe(true);
  const another = manager(),
    controller = new AbortController();
  const cancelled = another
    .acquire('/profile/DevToolsActivePort', controller.signal)
    .catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(1);
  controller.abort();
  expect(await cancelled).toMatchObject({ category: 'session_unavailable' });
  expect(required(MultiplexSocket.instances[1]).readyState).toBe(3);
  expect(required(MultiplexSocket.instances[0]).readyState).toBe(1);
});

assertExamples(['cancel', 'timeout'] as const, restartExampleFixture)(
  '命令 %s 只拒绝自己的请求，迟到响应不污染其他租约',
  async (mode) => {
    const pool = manager(),
      a = await acquire(pool),
      b = await acquire(pool);
    const socket = required(MultiplexSocket.instances[0]);
    socket.silent.add('Target.getTargets');
    const controller = new AbortController();
    const failed = a
      .call('Target.getTargets', {}, undefined, controller.signal)
      .catch((error: unknown) => error);
    const command = required(socket.commands.at(-1));
    if (mode === 'cancel') controller.abort();
    else await vi.advanceTimersByTimeAsync(20_001);
    expect(await failed).toMatchObject({ category: 'session_unavailable' });
    socket.message({ id: command.id, result: 'late' });
    socket.silent.clear();
    expect(
      await b.call('Target.getTargets', {}, undefined, new AbortController().signal),
    ).toHaveProperty('targetInfos');
    expect(socket.readyState).toBe(1);
    expect(MultiplexSocket.instances).toHaveLength(1);
  },
);

/** 给合成租约附加指定页，测试按响应返回的编号路由。 */
async function attach(lease: CdpConnectionLease, targetId: string): Promise<string> {
  const attached = (await lease.call(
    'Target.attachToTarget',
    { targetId, flatten: true },
    undefined,
    new AbortController().signal,
  )) as { sessionId: string };
  return attached.sessionId;
}

it('浏览器级分离事件仅冻结所属租约，重复通知及跨租约伪造事件无效', async () => {
  const pool = manager();
  const first = await acquire(pool);
  const second = await acquire(pool);
  const sessionId = await attach(first, 'first');
  const other = await attach(second, 'second');
  const socket = required(MultiplexSocket.instances[0]);
  const lost = vi.fn();
  first.onDisconnected(lost);
  const signal = new AbortController().signal;
  socket.silent.add('Runtime.evaluate');
  const pending = first.call('Runtime.evaluate', {}, sessionId, signal);
  const detached = { method: 'Target.detachedFromTarget', params: { sessionId } };
  socket.message({ ...detached, sessionId: other });
  expect(lost).not.toHaveBeenCalled();
  socket.message(detached);
  socket.message(detached);
  await expect(pending).rejects.toThrow('session_unavailable');
  expect(lost).toHaveBeenCalledTimes(1);
  expect(first.available).toBe(false);
  await expect(second.call('Network.enable', {}, other, signal)).resolves.toEqual({});
  expect(socket.readyState).toBe(1);
});

it('主动分离先于命令确认送达时，保留租约和其他附加关系并拒绝跨租约关闭', async () => {
  const pool = manager();
  const first = await acquire(pool);
  const second = await acquire(pool);
  const sessionId = await attach(first, 'temporary');
  const remaining = await attach(first, 'primary');
  const socket = required(MultiplexSocket.instances[0]);
  const signal = new AbortController().signal;
  await expect(
    second.call('Target.closeTarget', { targetId: 'primary' }, undefined, signal),
  ).rejects.toThrow('session_unavailable');
  await expect(
    second.call('Target.detachFromTarget', { sessionId: 'unknown' }, undefined, signal),
  ).rejects.toThrow('session_unavailable');
  expect(socket.commands).toHaveLength(2);
  const detaching = first.call('Target.detachFromTarget', { sessionId }, undefined, signal);
  socket.message({ method: 'Target.detachedFromTarget', params: { sessionId } });
  await detaching;
  await expect(first.call('Network.enable', {}, sessionId, signal)).rejects.toThrow(
    'session_unavailable',
  );
  await expect(first.call('Network.enable', {}, remaining, signal)).resolves.toEqual({});
  expect(first.available).toBe(true);
  expect(second.available).toBe(true);
});

assertExamples(['event', 'result'], restartExampleFixture)(
  '超限 %s 只中止可识别的租约，不交付正文或关闭共享连接',
  async (kind) => {
    const pool = manager();
    const first = await acquire(pool);
    const second = await acquire(pool);
    const sessionId = await attach(first, 'page');
    const socket = required(MultiplexSocket.instances[0]);
    const observer = vi.fn();
    first.observe(observer);
    const signal = new AbortController().signal;
    const body = 'x'.repeat(4_000_000);
    if (kind === 'event') {
      socket.message({ method: 'Network.requestWillBeSent', params: { body }, sessionId });
    } else {
      socket.silent.add('Network.getResponseBody');
      const pending = first.call('Network.getResponseBody', {}, sessionId, signal);
      socket.message({ id: required(socket.commands.at(-1)).id, result: { body } });
      await expect(pending).rejects.toThrow('session_unavailable');
    }
    expect(observer).not.toHaveBeenCalled();
    expect(first.available).toBe(false);
    await expect(second.call('Target.getTargets', {}, undefined, signal)).resolves.toHaveProperty(
      'targetInfos',
    );
    expect(socket.readyState).toBe(1);
  },
);

assertExamples(['invalid', 'unattributed', 'hard_limit'], restartExampleFixture)(
  '无法安全归属的传输损坏 %s 关闭底层连接',
  async (kind) => {
    const pool = manager();
    const first = await acquire(pool);
    const second = await acquire(pool);
    const sessionId = await attach(first, 'page');
    const socket = required(MultiplexSocket.instances[0]);
    if (kind === 'invalid') socket.dispatchEvent(new MessageEvent('message', { data: '{' }));
    else if (kind === 'unattributed') socket.message({ result: 'x'.repeat(4_000_000) });
    else
      socket.message({ sessionId, method: 'Page.test', params: { body: 'x'.repeat(8_000_000) } });
    expect(first.available).toBe(false);
    expect(second.available).toBe(false);
    expect(socket.readyState).toBe(3);
  },
);

it('真正断线使全部租约失效，只在下一次明确 acquire 时建立新连接', async () => {
  const pool = manager(),
    a = await acquire(pool),
    b = await acquire(pool);
  const first = vi.fn(),
    second = vi.fn();
  a.onDisconnected(first);
  b.onDisconnected(second);
  required(MultiplexSocket.instances[0]).close();
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledTimes(1);
  expect(a.available).toBe(false);
  expect(b.available).toBe(false);
  const late = vi.fn();
  a.onDisconnected(late);
  expect(late).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(MultiplexSocket.instances).toHaveLength(1);
  const reconnected = await acquire(pool);
  expect(reconnected.browserIdentity).toBe(a.browserIdentity);
  expect(reconnected.browserIdentity).not.toContain('/devtools/');
  expect(MultiplexSocket.instances).toHaveLength(2);
});

it('不同端点和不同 Worker 管理器独立，关闭一个不影响另一个', async () => {
  const first = manager(),
    second = manager();
  const initial = await acquire(first);
  vi.mocked(readFile).mockResolvedValueOnce('9333\n/devtools/browser/other');
  const otherBrowser = await acquire(first, '/other/DevToolsActivePort');
  const otherWorker = await acquire(second);
  expect(initial.browserIdentity).not.toBe(otherBrowser.browserIdentity);
  expect(initial.browserIdentity).not.toBe(otherWorker.browserIdentity);
  expect(MultiplexSocket.instances).toHaveLength(3);
  await first.close();
  expect(otherBrowser.available).toBe(false);
  expect(otherWorker.available).toBe(true);
  await expect(
    first.acquire('/profile/DevToolsActivePort', new AbortController().signal),
  ).rejects.toMatchObject({ category: 'session_unavailable' });
});

it('单个页面观察器异常不会中断其他租约的事件与命令', async () => {
  const pool = manager(),
    a = await acquire(pool),
    b = await acquire(pool);
  const attached = (await a.call(
    'Target.attachToTarget',
    { targetId: 'page' },
    undefined,
    new AbortController().signal,
  )) as { sessionId: string };
  const failed = vi.fn(),
    unaffected = vi.fn();
  a.onDisconnected(failed);
  b.onDisconnected(unaffected);
  a.setCleanup(async () => {
    await a.call(
      'Target.closeTarget',
      { targetId: 'page' },
      undefined,
      new AbortController().signal,
    );
  });
  a.observe(() => {
    throw new Error('synthetic observer failure');
  });
  required(MultiplexSocket.instances[0]).message({
    sessionId: attached.sessionId,
    method: 'Page.frameNavigated',
  });
  expect(failed).toHaveBeenCalledTimes(1);
  expect(unaffected).not.toHaveBeenCalled();
  expect(
    await b.call('Target.getTargets', {}, undefined, new AbortController().signal),
  ).toHaveProperty('targetInfos');
  await a.release();
  expect(
    required(MultiplexSocket.instances[0]).commands.some(
      (command) => command.method === 'Target.closeTarget',
    ),
  ).toBe(true);
});

assertExamples(
  [
    ['Target.attachToTarget', { sessionId: 'late-session' }, 'Target.detachFromTarget'],
    ['Target.createTarget', { targetId: 'late-page' }, 'Target.closeTarget'],
  ] as const,
  restartExampleFixture,
)('释放后迟到的 %s 只清理自身资源，不交付旧结果', async (method, result, cleanup) => {
  const pool = manager(),
    a = await acquire(pool),
    b = await acquire(pool);
  const socket = required(MultiplexSocket.instances[0]);
  socket.silent.add(method);
  const pending = a
    .call(method, { url: 'about:blank', targetId: 'page' }, undefined, new AbortController().signal)
    .catch((error: unknown) => error);
  const command = required(socket.commands.at(-1));
  await a.release();
  expect(await pending).toMatchObject({ category: 'session_unavailable' });
  socket.message({ id: command.id, result });
  await vi.advanceTimersByTimeAsync(1);
  expect(socket.commands.at(-1)).toMatchObject({ method: cleanup, params: result });
  expect(b.available).toBe(true);
  expect(socket.readyState).toBe(1);
});

it('迟到页面关闭失败记入原任务，不能串入同时共享连接的其他任务', async () => {
  const pool = manager();
  const original = vi.fn();
  const other = vi.fn();
  await observePlatformWindows(original, async () => {
    const lease = await acquire(pool);
    const socket = required(MultiplexSocket.instances[0]);
    socket.silent.add('Target.createTarget');
    const pending = lease.call('Target.createTarget', {}, undefined, new AbortController().signal);
    const command = required(socket.commands.at(-1));
    const failure = expect(pending).rejects.toThrow('session_unavailable');
    await lease.release();
    await failure;
    await observePlatformWindows(other, async () => {
      socket.failMethod = 'Target.closeTarget';
      socket.message({ id: command.id, result: { targetId: 'late' } });
      await vi.advanceTimersByTimeAsync(1);
    });
  });
  expect(original.mock.calls).toEqual([['failed']]);
  expect(other).not.toHaveBeenCalled();
});

it('Worker 退出清理有五秒上限，借用页不因 detach 超时被关闭', async () => {
  const pool = manager(),
    lease = await acquire(pool);
  await lease.call(
    'Target.attachToTarget',
    { targetId: 'borrowed' },
    undefined,
    new AbortController().signal,
  );
  const socket = required(MultiplexSocket.instances[0]);
  socket.silent.add('Target.detachFromTarget');
  const closing = pool.close();
  await vi.advanceTimersByTimeAsync(5001);
  await closing;
  expect(socket.readyState).toBe(3);
  expect(socket.commands.some((command) => command.method === 'Target.closeTarget')).toBe(false);
});
