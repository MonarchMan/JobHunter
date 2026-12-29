import { onTestFinished } from 'vitest';
import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';
import {
  createLocalWebContainer,
  type WebApplicationContainer,
} from '../../src/server/write-runtime.js';
import { testDatabase } from './database.js';

/** 使用独立数据目录装配 Web 服务，保留显式播种和重启的能力，不启动任务宿主。 */
export async function webFixture(): Promise<
  Awaited<ReturnType<typeof testDatabase>> & {
    open(options?: Parameters<typeof createLocalWebContainer>[1]): WebApplicationContainer;
  }
> {
  const db = await testDatabase();
  const bootstrap = resolveBootstrapConfig({
    cli: { dataRoot: db.path },
    environment: {},
    cwd: db.path,
  });
  const config = resolveAppConfig({ bootstrap, environment: {} });
  let container: WebApplicationContainer | undefined;
  onTestFinished(() => container?.close());
  return {
    ...db,
    open(options) {
      container?.close();
      container = createLocalWebContainer(config, options);
      return container;
    },
  };
}
