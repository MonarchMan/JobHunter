import './fixtures/command-tasks.js';
import { command } from './fixtures/cli.js';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { acquireTaskServiceLock } from '@jobhunter/common/task-host-runtime';
import {
  firstPartyPhysicalSourceCatalog,
  firstPartySourceCatalog,
} from '@jobhunter/recruitment/catalog-data';

it('does not let an argument named version bypass the host lock', async () => {
  const root = await createTemporaryDataRoot('jobhunter-cli-owner-');
  const release = acquireTaskServiceLock(root.path, 'web');
  if (!release) throw new Error('Expected owner lock');
  try {
    const result = await command(root.path, ['source', 'sync', 'version'], {
      workspaceRoot: root.path,
    });
    expect(result.exitCode).toBe(2);
    expect(result.body).toMatchObject({
      error: {
        code: 'HOST_ALREADY_RUNNING',
        details: { owner: { kind: 'web', pid: process.pid } },
      },
    });
  } finally {
    release();
    await root.cleanup();
  }
});

describe('init and doctor commands', () => {
  it('resolves a POSIX-style relative data path with spaces and Chinese characters', async () => {
    const root = await createTemporaryDataRoot('jobhunter-cli-relative-');
    const relativeDataRoot = './相对 数据';
    const expectedDataRoot = path.resolve(root.path, '相对 数据');
    try {
      const result = await command(relativeDataRoot, ['init'], { cwd: root.path });
      expect(result.exitCode).toBe(0);
      expect(result.body).toMatchObject({
        ok: true,
        data: { dataRoot: expectedDataRoot },
      });
      expect((await stat(expectedDataRoot)).isDirectory()).toBe(true);
      expect(result.stderr).toBe('');
    } finally {
      await root.cleanup();
    }
  });

  it('initializes idempotently without overwriting config and reports optional model degradation', async () => {
    const root = await createTemporaryDataRoot('jobhunter-cli-init-');
    const dataRoot = path.join(root.path, '中文 数据');
    const companies = new Set(firstPartySourceCatalog.map((item) => item.company.id)).size;
    const sources = firstPartyPhysicalSourceCatalog.length;
    try {
      const envPath = path.join(root.path, '.env');
      await writeFile(envPath, 'DATA_ROOT=./ignored\n');
      const paths = { cwd: root.path };
      const first = await command(dataRoot, ['init'], paths);
      expect(first.exitCode).toBe(0);
      expect(first.body).toMatchObject({
        ok: true,
        data: {
          dataRoot,
          companies,
          sources,
          bootstrap: {
            defaultResumeTaskId: null,
            schedules: 1,
            sourceSyncTaskIds: [],
          },
        },
      });

      const configPath = path.join(dataRoot, 'config.json');
      await expect(stat(configPath)).rejects.toMatchObject({ code: 'ENOENT' });
      const second = await command(dataRoot, ['init'], paths);
      expect(second.exitCode).toBe(0);
      expect(second.body).toMatchObject({
        data: { companies, sources },
      });
      await expect(stat(configPath)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(envPath, 'utf8')).resolves.toBe('DATA_ROOT=./ignored\n');

      const doctor = await command(dataRoot, ['doctor'], paths);
      expect(doctor.exitCode).toBe(4);
      expect(doctor.body).toMatchObject({
        ok: true,
        data: {
          status: 'degraded',
          checks: ['healthy', 'healthy', 'healthy', 'degraded'].map((status) => ({ status })),
        },
      });
      expect(doctor.stderr).toBe('');
    } finally {
      await root.cleanup();
    }
  });
});
