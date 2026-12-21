import { expect, it } from 'vitest';
import { utcInstant } from '@jobhunter/common/domain';
import {
  CleanupService,
  type CleanupFileStore,
  type CleanupRepository,
} from '../src/operations/cleanup-service.js';
import {
  createCleanupTaskHandler,
  defaultCleanupPolicy,
} from '../src/operations/cleanup-handler.js';

/** 通过真实清理服务验证任务的预览和确认分派，不扩大候选。 */
it('previews without deleting and executes only the confirmed plan', async () => {
  const deleted: unknown[] = [];
  const repository: CleanupRepository = {
    listCandidates: () => [],
    listRegisteredArtifactPaths: () => [],
    deleteCandidates: (candidates) => deleted.push(...candidates),
  };
  const files: CleanupFileStore = {
    listArtifactFiles: () => Promise.resolve([]),
    remove: () => Promise.resolve(),
  };
  const handler = createCleanupTaskHandler({
    cleanup: new CleanupService({ repository, files }),
  });
  const context = {
    signal: new AbortController().signal,
    clock: { now: () => utcInstant(100_000) },
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    services: {},
  };
  const preview = await handler.execute(context, {
    action: 'preview',
    ...defaultCleanupPolicy,
  });
  expect(preview).toMatchObject({ kind: 'cleanup' });
  expect(deleted).toEqual([]);
  if (!('confirmationToken' in preview)) throw new Error('Missing cleanup token');
  await expect(
    handler.execute(context, { action: 'confirm', confirmationToken: preview.confirmationToken }),
  ).resolves.toEqual({ deleted: 0, bytes: 0 });
});
