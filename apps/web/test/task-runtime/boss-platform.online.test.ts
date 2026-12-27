import { platformFixture } from '../fixtures/platform.js';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it } from 'vitest';
import type {
  BossCommand,
  BossResult,
} from '@jobhunter/recruitment/platform-application/platforms';

/** 批次现在自动补齐本页全部详情，必须额外显式选择新语义，避免复用旧环境意外扩大请求量。 */
it.skipIf(
  !process.env.BOSS_CDP_PORT_FILE ||
    !process.env.BOSS_CDP_TARGET_ID ||
    process.env.BOSS_SMOKE_AUTO_BATCH !== '1',
)(
  'BOSS production wiring saves bounded HTTP details with one browser session',
  async () => {
    const { db: database, web, run: execute, jobs, checkIsolation } = await platformFixture('boss');
    const pageCount = process.env.BOSS_SMOKE_PAGES === '2' ? 2 : 1;
    let lastRequestAt: number | null = null;
    /** 用与 Web 一致的发布入口驱动真实生产 Worker，仅记录数量和状态。 */
    const run = async (command: BossCommand): Promise<BossResult> => {
      // 1、恢复后降低请求密度；间隔不保证免于风控，不作失败重试。
      if (command.action === 'next' || command.action === 'detail') {
        if (lastRequestAt !== null) await delay(Math.max(0, 30_000 - (Date.now() - lastRequestAt)));
        lastRequestAt = Date.now();
      }
      return execute(command);
    };
    const connected = await run({
      action: 'connect',
      acquisitionMode: 'http',
      portFile: String(process.env.BOSS_CDP_PORT_FILE),
      targetId: String(process.env.BOSS_CDP_TARGET_ID),
    });
    const generation = connected.generation;
    let kept = 0;
    for (let page = 0; page < pageCount; page++) {
      const batch = await run({ action: 'next', generation });
      if (!batch.candidates?.length) throw new Error('Smoke needs a non-anonymous candidate.');
      expect(batch.savedCount).toBe(batch.candidates.length);
      kept += batch.candidates.length;
      const saved = jobs.query({ sourceKind: 'platform', providerKey: 'boss' });
      for (const job of saved.items) expect(jobs.get(job.id)?.description).toBeTruthy();
      if (!batch.hasMore) break;
    }
    checkIsolation();
    const savedCount = database.client.prepare('SELECT count(*) FROM jobs').pluck().get();
    expect(savedCount).toBe(kept);
    await run({ action: 'disconnect', generation });
    expect(web.snapshot().connection?.status).toBe('disconnected');
  },
  600_000,
);
