import { randomUUID } from 'node:crypto';
import { expect, onTestFinished } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import { SqliteJobScoreReader } from '@jobhunter/matching/persistence/job-score-reader';
import { SqliteJobQueryRepository } from '@jobhunter/recruitment/persistence/job-query-repository';
import { scanTaskProjection } from '@jobhunter/recruitment/persistence/scan-task-sql';
import type { PlatformProviderKey } from '@jobhunter/recruitment/platform-contracts';
import {
  bossResultSchema,
  type BossCommand,
  type BossResult,
} from '@jobhunter/recruitment/platform-application/platforms';
import { createProductionTaskApplication } from '../../src/server/task-runtime.js';
import type { WebApplicationContainer } from '../../src/server/container.js';
import { webFixture } from './web.js';

type Services = WebApplicationContainer['services'];

/** 从 Web 发布到任务执行、入库、统一查询使用真实组装，离线用例只替换平台连接器。 */
export async function platformFixture(provider: PlatformProviderKey): Promise<{
  db: Awaited<ReturnType<typeof webFixture>>;
  services: Services;
  web: Services[PlatformProviderKey];
  jobs: SqliteJobQueryRepository;
  run: (command: BossCommand) => Promise<BossResult & { taskId: string }>;
  checkIsolation: () => void;
}> {
  const db = await webFixture();
  const { services } = db.open();
  const web = services[provider];
  const worker = createProductionTaskApplication({ dataRoot: db.path, platformBatchesPerRun: 1 });
  onTestFinished(() => worker.close());
  return {
    db,
    web,
    services,
    jobs: new SqliteJobQueryRepository(db.client, new SqliteJobScoreReader(db.client)),
    async run(command) {
      const { taskId } = web.mutate({ command, idempotencyToken: randomUUID() });
      expect(await worker.engine.runOnce('platform.' + provider)).toBe(true);
      const task = services.tasks.get(parseId(taskId, 'Task'));
      if (task?.status !== 'succeeded')
        throw new Error(`${command.action}: ${task?.errorSummary ?? 'task failed'}`);
      return { ...bossResultSchema.parse(task.result), taskId };
    },
    checkIsolation() {
      expect(db.client.prepare(`SELECT count(*) FROM ${scanTaskProjection}`).pluck().get()).toBe(0);
      expect(
        db.client.prepare('SELECT count(*) FROM jobs WHERE missing_count<>0').pluck().get(),
      ).toBe(0);
      expect(db.client.pragma('foreign_key_check')).toEqual([]);
    },
  };
}
