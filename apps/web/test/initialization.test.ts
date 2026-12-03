import { assertExamples } from '../../../scripts/test/examples.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { processSingleton } from '../src/server/process-singleton.js';
import { register } from '../instrumentation.js';

const mocked = vi.hoisted(() => ({ getWebContainer: vi.fn(), warmDevelopmentRoutes: vi.fn() }));
vi.mock('../src/server/container.js', () => mocked);
vi.mock('../src/server/dev-route-warmup.js', () => mocked);

/** 释放每个合成样本独立使用的夹具状态。 */
function resetExampleFixture(): void {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
}
afterEach(resetExampleFixture);

/** 构造正式 Node 宿主环境；不提供真实数据目录或连接数据库。 */
function productionEnvironment(): void {
  vi.stubEnv('NEXT_RUNTIME', 'nodejs');
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('TASK_HOST_TOKEN', 'isolated-test');
  vi.stubEnv('NEXT_PHASE', undefined);
  vi.stubEnv('JOBHUNTER_BROWSER_TEST_RUN_ID', undefined);
}

describe('production Web initialization', () => {
  assertExamples(
    [
      ['NEXT_RUNTIME', 'edge'],
      ['TASK_HOST_TOKEN', ''],
      ['NEXT_PHASE', 'phase-production-build'],
      ['JOBHUNTER_BROWSER_TEST_RUN_ID', 'fixture'],
    ],
    resetExampleFixture,
  )('does not initialize the application for %s=%s', async (name, value) => {
    productionEnvironment();
    vi.stubEnv(name, value);
    await register();
    expect(mocked.getWebContainer).not.toHaveBeenCalled();
    expect(mocked.warmDevelopmentRoutes).not.toHaveBeenCalled();
  });

  it('starts developer compilation without waiting for it or opening the database', async () => {
    productionEnvironment();
    vi.stubEnv('NODE_ENV', 'development');
    const compilation = Promise.withResolvers<undefined>();
    mocked.warmDevelopmentRoutes.mockReturnValueOnce(compilation.promise);
    await register();
    expect(mocked.warmDevelopmentRoutes).toHaveBeenCalledOnce();
    expect(mocked.getWebContainer).not.toHaveBeenCalled();
    compilation.resolve(undefined);
  });

  it('waits for readiness and propagates initialization failure', async () => {
    productionEnvironment();
    let resolve!: () => void;
    mocked.getWebContainer.mockReturnValue(new Promise<void>((done) => (resolve = done)));
    let ready = false;
    const waiting = register().then(() => {
      ready = true;
    });
    await vi.waitFor(() => {
      expect(mocked.getWebContainer).toHaveBeenCalledOnce();
    });
    expect(ready).toBe(false);
    resolve();
    await waiting;
    expect(ready).toBe(true);
    expect(mocked.warmDevelopmentRoutes).not.toHaveBeenCalled();
    mocked.getWebContainer.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(register()).rejects.toThrow('database unavailable');
  });

  it('shares initialization across separate module caches without replacing the first factory', async () => {
    const slot = {};
    const value = {};
    const first = vi.fn(() => Promise.resolve(value));
    const other = vi.fn(() => Promise.resolve({}));
    const pending = processSingleton(slot, first);
    vi.resetModules();
    const secondModule = await import('../src/server/process-singleton.js');
    expect(secondModule.processSingleton(slot, other)).toBe(pending);
    expect(await pending).toBe(value);
    expect(first).toHaveBeenCalledOnce();
    expect(other).not.toHaveBeenCalled();
  });
});
