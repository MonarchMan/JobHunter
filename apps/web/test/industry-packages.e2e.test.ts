import { describe, expect, it } from 'vitest';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { parseId, SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import { composeSourceRuntime } from '@jobhunter/recruitment/source-runtime';
import { JobSyncService } from '@jobhunter/recruitment/sync/job-sync-service';
import { SqliteUnitOfWork } from '@jobhunter/recruitment/persistence/unit-of-work';
import { fixtureIndustry } from '../../../packages/recruitment/test/fixtures/industry-packages.js';
import { createLocalWebContainer } from '../src/server/container.js';

describe('host industry selection', () => {
  it('shows a newly composed industry through the unchanged source, job list and detail services', async () => {
    const root = await createTemporaryDataRoot('jh-web-industry-');
    const packages = [fixtureIndustry('manufacturing', 80)];
    const composition = composeSourceRuntime(packages);
    const config = resolveAppConfig({
      bootstrap: resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      }),
      environment: {},
    });
    const web = createLocalWebContainer(config, {
      sourcePackages: packages.map((value) => value.manifest),
    });
    const database = openSqliteDatabase({ dataRoot: root.path });
    try {
      const sources = web.services.webSources.list();
      expect(sources).toHaveLength(1);
      const source = sources[0];
      if (!source) throw new Error('Missing new industry source');
      const service = new JobSyncService({
        uow: new SqliteUnitOfWork(database.client),
        registry: composition.registry,
        http: {
          request: () => Promise.reject(new Error('Offline fixture must not use the network')),
        },
        clock: { now: () => utcInstant(Date.now()) },
        ids: new SystemIdGenerator(),
        options: { normalizerVersion: 'normalize-v1' },
      });
      await expect(
        service.run(
          { sourceId: parseId(source.id, 'JobSource'), trigger: 'manual' },
          new AbortController().signal,
        ),
      ).resolves.toMatchObject({ status: 'succeeded' });
      const page = web.services.jobs.list({ page: 1, companies: ['manufacturing'] });
      expect(page.total).toBe(1);
      const job = page.items[0];
      if (!job) throw new Error('Missing synchronized job');
      expect(web.services.jobs.show(job.id)).toMatchObject({
        companyName: 'manufacturing',
        title: 'manufacturing工程实习生',
      });
      expect(web.services.webSources.list()[0]?.healthStatus).toBe('healthy');
      expect(() => createLocalWebContainer(config, { sourcePackages: [] })).toThrow(
        /Source plugin unavailable/,
      );
      expect(web.services.jobs.list({ page: 1 }).total).toBe(1);
    } finally {
      database.close();
      web.close();
      await root.cleanup();
    }
  });

  it('does not replace an empty host selection with built-in sources', async () => {
    const root = await createTemporaryDataRoot('jh-web-empty-industry-');
    const config = resolveAppConfig({
      bootstrap: resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      }),
      environment: {},
    });
    const web = createLocalWebContainer(config, { sourcePackages: [] });
    try {
      expect(web.services.webSources.list()).toEqual([]);
    } finally {
      web.close();
      await root.cleanup();
    }
  });
});
