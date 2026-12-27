import { testDatabase } from '../fixtures/database.js';
import { persistOfficialJob } from '../fixtures/official-job.js';
import { describe, it, expect } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { utcInstant } from '@jobhunter/common/domain';
import { makeNormalizedJob } from '@jobhunter/recruitment/testing';
import { PersistenceError } from '@jobhunter/common/persistence/errors';
import { SqliteArtifactStore } from '@jobhunter/user/persistence/artifact-store';
import { SqliteSettingsStore } from '@jobhunter/recruitment/persistence/settings';
import { SqliteUnitOfWork } from '@jobhunter/recruitment/persistence/unit-of-work';
describe('SqliteUnitOfWork and job repository', () => {
  it('atomically persists a job, revision, observation and first status event', async () => {
    const handle = await testDatabase();
    const normalized = makeNormalizedJob();
    const uow = persistOfficialJob(handle, normalized);

    for (const table of ['jobs', 'job_observations', 'events']) {
      expect(handle.client.prepare(`SELECT count(*) FROM ${table}`).pluck().get()).toBe(1);
    }
    const current = uow.run(({ jobs }) =>
      jobs.findCurrent({ sourceId: normalized.sourceId, externalJobId: normalized.externalJobId }),
    );
    expect(current?.normalized).toEqual(normalized);
    expect(current?.revisionNumber).toBe(1);
  });

  it('rolls back the current projection and status event when observation insertion fails', async () => {
    const handle = await testDatabase();
    handle.client.exec(
      "CREATE TEMP TRIGGER fixture_observation_failure BEFORE INSERT ON job_observations BEGIN SELECT RAISE(ABORT, 'synthetic observation failure'); END",
    );
    expect(() => persistOfficialJob(handle)).toThrow(/synthetic observation failure/);
    for (const table of ['jobs', 'events', 'job_observations']) {
      expect(handle.client.prepare(`SELECT count(*) FROM ${table}`).pluck().get()).toBe(0);
    }
  });

  it('rejects asynchronous work before committing it', async () => {
    const handle = await testDatabase();
    const uow = new SqliteUnitOfWork(handle.client);
    expect(() => uow.run(() => Promise.resolve())).toThrow(/must be synchronous/);
  });
});

describe('SqliteArtifactStore', () => {
  it('writes atomically under the data root and reuses duplicate content', async () => {
    const handle = await testDatabase();
    const store = new SqliteArtifactStore(handle.client, handle.dataRoot);
    const duplicate = {
      kind: 'resume' as const,
      mediaType: 'text/plain',
      content: new TextEncoder().encode('same content'),
    };
    const first = await store.put({
      ...duplicate,
      id: '018f0000-0000-7000-8000-000000000030',
      createdAt: utcInstant(1),
    });
    const second = await store.put({
      ...duplicate,
      id: '018f0000-0000-7000-8000-000000000031',
      createdAt: utcInstant(2),
    });
    expect(second.id).toBe(first.id);
    expect(await readFile(store.resolve(first.relativePath), 'utf8')).toBe('same content');
    expect(handle.client.prepare('SELECT count(*) FROM entities').pluck().get()).toBe(1);
    expect(handle.client.prepare('SELECT count(*) FROM files').pluck().get()).toBe(1);
  });

  it('rejects absolute and parent traversal paths', async () => {
    const handle = await testDatabase();
    const store = new SqliteArtifactStore(handle.client, handle.dataRoot);
    expect(() => store.resolve('../outside')).toThrow(PersistenceError);
    expect(() => store.resolve(path.resolve('outside'))).toThrow(PersistenceError);
  });

  it('reads and verifies an exact logical file version', async () => {
    const handle = await testDatabase();
    const store = new SqliteArtifactStore(handle.client, handle.dataRoot);
    const fileId = '018f0000-0000-7000-8000-000000000033';
    const document = { id: fileId, kind: 'interview_research' as const };
    const write = (version: number): ReturnType<typeof store.put> =>
      store.put({
        ...document,
        mediaType: 'text/markdown; charset=utf-8',
        content: new TextEncoder().encode('frozen prompt v' + String(version)),
        createdAt: utcInstant(version),
        logicalFile: version === 1 ? 'new' : 'reuse',
      });
    await write(1);
    const second = await write(2);
    const first = { ...document, versionNo: 1, maximumBytes: 1024 };
    const latest = { ...first, versionNo: 2 };
    const firstContent = await store.read(first);
    expect(new TextDecoder().decode(firstContent.content)).toBe('frozen prompt v1');
    await expect(store.read({ ...first, kind: 'resume' })).rejects.toThrow(/not found/u);
    await expect(store.read({ ...latest, maximumBytes: 4 })).rejects.toThrow(/size/u);
    await writeFile(store.resolve(second.relativePath), 'tampered content', 'utf8');
    await expect(store.read(latest)).rejects.toThrow(/stored metadata|content hash/u);
  });
});

describe('SqliteSettingsStore', () => {
  it('accepts only allowlisted, schema-valid, non-sensitive settings', async () => {
    const handle = await testDatabase();
    const settings = new SqliteSettingsStore(handle.client);
    settings.set('ui.jobList', { pageSize: 50, sort: 'updated_desc' }, utcInstant(1));
    expect(settings.get('ui.jobList')).toEqual({ pageSize: 50, sort: 'updated_desc' });
    expect(() => {
      settings.set('model.apiKey', { value: 'secret' }, utcInstant(2));
    }).toThrow(/not allowlisted/);
    expect(() => {
      settings.set(
        'ui.jobList',
        { pageSize: 50, sort: 'updated_desc', apiKey: 'secret' },
        utcInstant(2),
      );
    }).toThrow();
  });
});
