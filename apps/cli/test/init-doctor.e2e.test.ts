import { runLocalCli, type CliIo } from '../src/index.js';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { vi, describe, expect, it } from 'vitest';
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
    const output = memoryIo();
    expect(
      await runLocalCli({
        argv: ['--json', '--data-root', root.path, 'source', 'sync', 'version'],
        io: output.io,
        environment: {},
        workspaceRoot: root.path,
      }),
    ).toBe(2);
    expect(JSON.parse(output.stdout.join(''))).toMatchObject({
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

/** 构造测试输入或执行断言的辅助逻辑。 */
function memoryIo(): { readonly io: CliIo; readonly stdout: string[]; readonly stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: {
      stdout: {
        write: (value) => {
          stdout.push(value);
        },
      },
      stderr: {
        write: (value) => {
          stderr.push(value);
        },
      },
    },
  };
}

describe('init and doctor commands', () => {
  it('resolves a POSIX-style relative data path with spaces and Chinese characters', async () => {
    const root = await createTemporaryDataRoot('jobhunter-cli-relative-');
    const relativeDataRoot = './相对 数据';
    const expectedDataRoot = path.resolve(root.path, '相对 数据');
    try {
      const output = memoryIo();
      expect(
        await runLocalCli({
          argv: ['--json', '--data-root', relativeDataRoot, 'init'],
          io: output.io,
          environment: {},
          cwd: root.path,
        }),
      ).toBe(0);
      expect(JSON.parse(output.stdout.join(''))).toMatchObject({
        ok: true,
        data: { dataRoot: expectedDataRoot },
      });
      expect((await stat(expectedDataRoot)).isDirectory()).toBe(true);
      expect(output.stderr).toEqual([]);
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
      const firstOutput = memoryIo();
      const firstExit = await runLocalCli({
        argv: ['--json', '--data-root', dataRoot, 'init'],
        io: firstOutput.io,
        environment: {},
        cwd: root.path,
      });
      expect(firstExit).toBe(0);
      const initialized = JSON.parse(firstOutput.stdout.join('')) as {
        readonly data: {
          readonly dataRoot: string;
          readonly companies: number;
          readonly sources: number;
          readonly bootstrap: {
            readonly defaultResumeTaskId: string | null;
            readonly sourceSyncTaskIds: readonly string[];
            readonly schedules: number;
          };
        };
      };
      expect(initialized).toMatchObject({
        ok: true,
        data: {
          dataRoot,
          companies,
          sources,
          bootstrap: {
            defaultResumeTaskId: null,
            schedules: 1,
          },
        },
      });
      expect(initialized.data.bootstrap.sourceSyncTaskIds).toHaveLength(0);
      expect(
        initialized.data.bootstrap.sourceSyncTaskIds.every((id) => typeof id === 'string'),
      ).toBe(true);

      const configPath = path.join(dataRoot, 'config.json');
      await expect(stat(configPath)).rejects.toMatchObject({ code: 'ENOENT' });
      const secondOutput = memoryIo();
      expect(
        await runLocalCli({
          argv: ['--json', '--data-root', dataRoot, 'init'],
          io: secondOutput.io,
          environment: {},
          cwd: root.path,
        }),
      ).toBe(0);
      expect(JSON.parse(secondOutput.stdout.join(''))).toMatchObject({
        data: { companies, sources },
      });
      await expect(stat(configPath)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(envPath, 'utf8')).resolves.toBe('DATA_ROOT=./ignored\n');

      const doctorOutput = memoryIo();
      expect(
        await runLocalCli({
          argv: ['--json', '--data-root', dataRoot, 'doctor'],
          io: doctorOutput.io,
          environment: {},
          cwd: root.path,
        }),
      ).toBe(4);
      const doctor = JSON.parse(doctorOutput.stdout.join('')) as {
        readonly ok: boolean;
        readonly data: { readonly status: string; readonly checks: { readonly status: string }[] };
      };
      expect(doctor).toMatchObject({ ok: true, data: { status: 'degraded' } });
      expect(doctor.data.checks.map((check) => check.status)).toEqual([
        'healthy',
        'healthy',
        'healthy',
        'degraded',
      ]);
      expect(doctorOutput.stderr).toEqual([]);
    } finally {
      await root.cleanup();
    }
  });
});

// 命令契约测试不启动网络执行器；中央服务真实生命周期由 embedded-tasks 覆盖。
vi.mock(import('@jobhunter/common/task-host-runtime'), async (original) => ({
  ...(await original()),
  ensureConfiguredTaskHost: vi.fn(() => Promise.resolve()),
  allowConfiguredTask: vi.fn(() => Promise.resolve()),
}));

// 命令契约使用合成等待投影，不领取或执行持久任务；真实等待及线程生命周期由 embedded-tasks 覆盖。
vi.mock(import('@jobhunter/recruitment/source-management-service'), async (original) => {
  const actual = await original();
  return {
    ...actual,
    TaskWaitService: class extends actual.TaskWaitService {
      readonly projection: ConstructorParameters<typeof actual.TaskWaitService>[0];
      constructor(...args: ConstructorParameters<typeof actual.TaskWaitService>) {
        super(...args);
        this.projection = args[0];
      }
      override wait(
        taskId: Parameters<InstanceType<typeof actual.TaskWaitService>['wait']>[0],
        signal: AbortSignal,
      ): ReturnType<InstanceType<typeof actual.TaskWaitService>['wait']> {
        signal.throwIfAborted();
        const task = this.projection.get(taskId);
        return Promise.resolve(task ? { ...task, status: 'succeeded' as const } : null);
      }
    },
  };
});
