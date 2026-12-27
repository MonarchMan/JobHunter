import { describe, expect, it } from 'vitest';
import { utcInstant } from '@jobhunter/common/domain';
import {
  CleanupService,
  type CleanupCandidate,
} from '@jobhunter/common/operations/cleanup-service';
import {
  createCleanupTaskHandler,
  defaultCleanupPolicy as policy,
} from '../src/operations/cleanup-handler.js';

const dayMs = 86400000;
describe('cleanup planning and confirmation', () => {
  /** 预览和确认共用一个可变仓储，模拟两阶段之间出现的新文件和注册记录。 */
  function fixture(): {
    service: CleanupService;
    deleted: CleanupCandidate[];
    removed: string[];
    registered: string[];
    candidates: CleanupCandidate[];
  } {
    const deleted: CleanupCandidate[] = [];
    const removed: string[] = [];
    const registered = ['artifacts/registered'];
    const candidates: CleanupCandidate[] = [];
    const service = new CleanupService({
      repository: {
        listCandidates: () => candidates,
        listRegisteredArtifactPaths: () => registered,
        deleteCandidates: (items) => {
          deleted.push(...items);
        },
      },
      files: {
        listArtifactFiles: () =>
          Promise.resolve([
            { relativePath: 'artifacts/old', bytes: 10, modifiedAt: dayMs },
            { relativePath: 'artifacts/young', bytes: 20, modifiedAt: 2 * dayMs - 1 },
            { relativePath: 'artifacts/registered', bytes: 30, modifiedAt: dayMs },
          ]),
        remove: (paths) => {
          removed.push(...paths);
          return Promise.resolve();
        },
      },
    });
    return { service, deleted, removed, registered, candidates };
  }
  it('previews eligible orphans without deleting, confirms only the original plan', async () => {
    const { service, deleted, removed, candidates } = fixture();
    const handler = createCleanupTaskHandler({ cleanup: service });
    const context = {
      signal: new AbortController().signal,
      clock: { now: () => utcInstant(2 * dayMs) },
      logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
      services: {},
    };
    const plan = await handler.execute(context, { action: 'preview', ...policy });
    expect(plan).toMatchObject({
      kind: 'cleanup',
      candidates: [{ kind: 'orphan_file', relativePath: 'artifacts/old', bytes: 10 }],
    });
    expect(deleted).toEqual([]);
    expect(removed).toEqual([]);
    if (!('confirmationToken' in plan)) throw new Error('Missing cleanup token');
    candidates.push({
      kind: 'agent_run',
      id: 'new-candidate',
      relativePath: null,
      bytes: 0,
      createdAt: 1,
    });
    await expect(
      handler.execute(context, { action: 'confirm', confirmationToken: plan.confirmationToken }),
    ).resolves.toEqual({ deleted: 1, bytes: 10 });
    expect(deleted).toEqual([]);
    expect(removed).toEqual(['artifacts/old']);
  });
  it('invalidates an orphan-file plan if the path becomes registered', async () => {
    const { service, registered, removed } = fixture();
    const plan = await service.plan(policy, { now: 2 * dayMs });
    registered.push('artifacts/old');
    await expect(service.execute(plan.confirmationToken, { now: 2 * dayMs + 1 })).rejects.toThrow(
      /changed after the dry-run/,
    );
    expect(removed).toEqual([]);
  });
});
