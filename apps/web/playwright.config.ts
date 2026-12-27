import { defineConfig, devices } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { browserFixtureAddress } from './src/server/browser-test-isolation.js';

const address = browserFixtureAddress(process.env);
// 1、子进程继承同一轮标识；每次独立运行使用新身份和构建目录。
const runId = process.env.JOBHUNTER_BROWSER_TEST_RUN_ID ?? randomUUID();
process.env.JOBHUNTER_BROWSER_TEST_RUN_ID = runId;
const pageChecks = /[\\/](?:accessibility|all-pages)\.spec\.ts$/;

/** 浏览器端端到端测试的运行环境配置。 */
export default defineConfig({
  testDir: './test/browser',
  fullyParallel: false,
  // 巡检只读取页面，动态路由使用独立样本。共享配置和业务数据的交互仍串行执行。
  workers: 2,
  projects: [
    { name: 'pages', testMatch: pageChecks, workers: 1 },
    { name: 'flows', testIgnore: pageChecks, workers: 1 },
  ],
  // 超时预算涵盖跨页流程，不作为导航性能断言。
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['line'], ['./test/browser/cleanup-reporter.ts', { runId }]],
  globalSetup: './test/browser/global-setup.ts',
  metadata: { fixtureRunId: runId },
  use: {
    baseURL: address.baseURL,
    trace: 'retain-on-failure',
    ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH
      ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } }
      : {}),
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: {
    command: `"${process.execPath}" node_modules/tsx/dist/cli.mjs test/browser/fixture-server.ts`,
    url: `${address.baseURL}/api/dashboard`,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
    env: {
      PLAYWRIGHT_FIXTURE_PORT: address.port,
      JOBHUNTER_BROWSER_TEST_RUN_ID: runId,
      NEXT_DIST_DIR: `.next-browser-fixture-${runId}`,
    },
    timeout: 180_000,
  },
});
