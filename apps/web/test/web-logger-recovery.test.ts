import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { getWebLogger } from '../src/server/logging.js';
import { queryLogFiles } from '@jobhunter/common/logging';

const load = vi.hoisted(() => vi.fn());
vi.mock('@jobhunter/common/config/index', () => ({ loadRuntimeAppConfig: load }));

it('retries configuration and file initialization before caching the recovered Web logger', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jh-web-log-'));
  const logs = join(root, 'logs');
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    load.mockRejectedValueOnce(new Error('unavailable')).mockResolvedValue({
      bootstrap: { dataRoot: { value: root } },
      logLevel: { value: 'info' },
    });
    await (await getWebLogger()).close();
    await writeFile(logs, 'blocked');
    await (await getWebLogger()).close();
    await rm(logs);
    const logger = await getWebLogger();
    expect(await getWebLogger()).toBe(logger);
    logger.error('web.request_failed', { correlationId: 'recovered' });
    await logger.close();
    expect(await readdir(logs)).toHaveLength(1);
    expect((await queryLogFiles(root, { correlationId: 'recovered' })).events).toHaveLength(1);
    expect(load).toHaveBeenCalledTimes(3);
  } finally {
    stderr.mockRestore();
    Reflect.deleteProperty(globalThis, '__jobhunterWebLogger');
    await rm(root, { recursive: true, force: true });
  }
});
