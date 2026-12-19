import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { hasActiveDatabaseConnection } from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { getWebContainer } from '../src/server/container.js';
import { getWebQueries } from '../src/server/web-queries.js';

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
    expect(queries.webJobs).toBe(container.services.webJobs);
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
