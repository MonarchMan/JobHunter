import { assertExamples } from '../../../scripts/test/examples.js';
import { describe, expect, it, vi } from 'vitest';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { getWebContainer } from '../src/server/container.js';
import {
  normalizeLoopbackHost,
  resolveWebChildEnvironment,
  resolveWebServerConfig,
} from '../src/server/host.js';
import path from 'node:path';
import { tmpdir } from 'node:os';
import {
  assertBrowserBuildDirectory,
  assertBrowserFixture,
  browserFixtureAddress,
  browserFixtureIdentity,
} from '../src/server/browser-test-isolation.js';
import { hasActiveDatabaseConnection } from '@jobhunter/common/persistence/connection';
import { getWebQueries } from '../src/server/web-queries.js';

describe('Web loopback startup policy', () => {
  assertExamples(['127.0.0.1', 'localhost', '::1', '[::1]'])('accepts loopback host %s', (host) => {
    expect(normalizeLoopbackHost(host)).toMatch(/^(127\.0\.0\.1|::1)$/);
  });

  assertExamples(['0.0.0.0', '::', '192.168.1.20', 'jobhunter.local'])(
    'rejects non-loopback host %s',
    (host) => {
      expect(() => normalizeLoopbackHost(host)).toThrow(/只能监听 loopback/);
    },
  );

  it('validates the port at startup', () => {
    expect(
      resolveWebServerConfig({ HOST: 'localhost', PORT: '4321', NODE_ENV: 'production' }),
    ).toEqual({
      host: '127.0.0.1',
      port: 4321,
      development: false,
    });
    expect(() => resolveWebServerConfig({ PORT: '0' })).toThrow(/PORT/);
  });

  it('enables source exports only for development child processes', () => {
    expect(
      resolveWebChildEnvironment(
        { NODE_ENV: 'development', NODE_OPTIONS: '--trace-warnings' },
        true,
      ),
    ).toEqual({
      NODE_ENV: 'development',
      NODE_OPTIONS: '--trace-warnings --conditions=development',
    });
    expect(
      resolveWebChildEnvironment(
        { NODE_ENV: 'development', NODE_OPTIONS: '--conditions=development' },
        true,
      ),
    ).toEqual({ NODE_ENV: 'development', NODE_OPTIONS: '--conditions=development' });
    expect(
      resolveWebChildEnvironment(
        { NODE_ENV: 'production', NODE_OPTIONS: '--trace-warnings' },
        false,
      ),
    ).toEqual({ NODE_ENV: 'production', NODE_OPTIONS: '--trace-warnings' });
  });
});

const id = '018f0000-0000-7000-8000-000000000001';
it('测试只接受夹具专属端口的 loopback 地址', () => {
  expect(browserFixtureAddress({})).toEqual({ port: '3217', baseURL: 'http://127.0.0.1:3217' });
  for (const value of [
    'https://example.com',
    'http://127.0.0.1:3210',
    'http://localhost:3217',
    'http://127.0.0.1:3217/jobs',
  ])
    expect(() => browserFixtureAddress({ PLAYWRIGHT_BASE_URL: value })).toThrow();
  for (const port of ['0', '80', '99999', '../var'])
    expect(() => browserFixtureAddress({ PLAYWRIGHT_FIXTURE_PORT: port })).toThrow();
});
it('真实数据目录或生产服务即使继承标识也不能冒充隔离夹具', () => {
  const env = {
    JOBHUNTER_BROWSER_TEST_RUN_ID: id,
    DATA_ROOT: path.join(tmpdir(), 'jobhunter-web-browser-test'),
  };
  expect(browserFixtureIdentity(env)).toBe(id);
  assertBrowserBuildDirectory({ ...env, NEXT_DIST_DIR: `.next-browser-fixture-${id}` });
  expect(() => {
    assertBrowserBuildDirectory({ ...env, NEXT_DIST_DIR: '.next' });
  }).toThrow();
  expect(browserFixtureIdentity({ ...env, NODE_ENV: 'production' })).toBeNull();
  expect(browserFixtureIdentity({ ...env, DATA_ROOT: path.resolve('var') })).toBeNull();
  expect(browserFixtureIdentity({ ...env, JOBHUNTER_BROWSER_TEST_RUN_ID: 'invalid' })).toBeNull();
});
it('普通服务与旧夹具的只读探测均拒绝，正确身份才放行', () => {
  expect(() => {
    assertBrowserFixture(new Response('{}'), id);
  }).toThrow('identity mismatch');
  expect(() => {
    assertBrowserFixture(new Response('{}', { headers: { 'x-jobhunter-test-run': 'old' } }), id);
  }).toThrow();
  expect(() => {
    assertBrowserFixture(
      new Response(null, { status: 302, headers: { 'x-jobhunter-test-run': id } }),
      id,
    );
  }).toThrow();
  expect(() => {
    assertBrowserFixture(new Response('{}', { headers: { 'x-jobhunter-test-run': id } }), id);
  }).not.toThrow();
});

it('独立入口首次查询仍完成初始化，随后完整容器复用连接且扩展开关立即可见', async () => {
  const root = await createTemporaryDataRoot('jh-web-query-runtime-');
  const workspaceRoot = path.resolve(import.meta.dirname, '../../..');
  vi.stubEnv('DATA_ROOT', root.path);
  vi.stubEnv('JOBHUNTER_WORKSPACE_ROOT', workspaceRoot);
  vi.stubEnv('TASK_HOST_TOKEN', undefined);
  vi.stubEnv('BASE_URL', 'https://example.invalid/v1');
  vi.stubEnv('MODEL', '');
  vi.stubEnv('API_KEY', '');
  let container: Awaited<ReturnType<typeof getWebContainer>> | undefined;
  try {
    const queries = await getWebQueries();
    container = await getWebContainer();
    expect(queries.dashboard).toBe(container.services.dashboard);
    expect(queries.usage).toBe(container.services.usage);
    expect(queries.usage.today('CNY')).toMatchObject({ requests: 0, cost: 0 });
    expect(queries.calendar).toBe(container.services.calendar);
    expect(queries.applications).toBe(container.services.applications);
    expect(queries.webProfiles).toBe(container.services.webProfiles);
    expect(queries.webJobs).toBe(container.services.webJobs);
    expect(queries.webJobDetails).toBe(container.services.webJobDetails);
    expect(queries.webSources.companyNames().length).toBeGreaterThan(0);
    const energyEnabled = (): boolean | undefined =>
      queries.extensions.list().find((item) => item.id === 'industry.new-energy')?.enabled;
    expect(energyEnabled()).toBe(false);
    container.services.extensions.set('industry.new-energy', true);
    expect(energyEnabled()).toBe(true);
  } finally {
    container?.close();
    vi.unstubAllEnvs();
    try {
      expect(hasActiveDatabaseConnection(path.join(root.path, 'jobhunter.sqlite'))).toBe(false);
    } finally {
      await root.cleanup();
    }
  }
});
