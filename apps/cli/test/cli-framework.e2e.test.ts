import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { cliExitCode, cliOutputJsonSchema, runCli, type CliContainer } from '../src/index.js';
import { describe, expect, it, vi } from 'vitest';
import { memoryIo } from './fixtures/cli.js';

/** 构造测试输入或执行断言的辅助逻辑。 */
function container(get: () => Readonly<Record<string, string>> = () => ({ app: 'test' })): {
  readonly value: CliContainer;
  readonly close: ReturnType<typeof vi.fn>;
} {
  const close = vi.fn(() => Promise.resolve());
  return { value: { version: { get }, close } satisfies CliContainer, close };
}

describe('CLI framework', () => {
  it.each([
    ['worker', 'start'],
    ['task', 'service', 'restart'],
  ])('rejects removed %s commands', async (...argv) => {
    const output = memoryIo();
    expect(await runCli({ argv, container: container().value, io: output.io })).toBe(
      cliExitCode.usage,
    );
  });
  it('renders human output and closes the container', async () => {
    const output = memoryIo();
    const fixture = container();
    await expect(
      runCli({ argv: ['version'], container: fixture.value, io: output.io }),
    ).resolves.toBe(cliExitCode.success);
    expect(output.stdout.join('')).toBe('app: test\n');
    expect(output.stderr).toEqual([]);
    expect(fixture.close).toHaveBeenCalledOnce();
  });

  it('keeps JSON stdout machine-readable and stderr empty on success', async () => {
    const output = memoryIo();
    const fixture = container();
    const exitCode = await runCli({
      argv: ['--json', 'version'],
      container: fixture.value,
      io: output.io,
    });
    expect(exitCode).toBe(0);
    expect(JSON.parse(output.stdout.join(''))).toEqual({
      ok: true,
      data: { versions: { app: 'test' } },
    });
    expect(output.stderr).toEqual([]);
  });

  it('maps usage and internal failures to stable exits without leaking errors', async () => {
    const usageOutput = memoryIo();
    expect(
      await runCli({ argv: ['missing'], container: container().value, io: usageOutput.io }),
    ).toBe(cliExitCode.usage);
    expect(usageOutput.stderr.join('')).toContain('USAGE_ERROR');

    const internalOutput = memoryIo();
    const internal = container(() => {
      throw new Error('private implementation detail');
    });
    expect(
      await runCli({
        argv: ['--json', 'version'],
        container: internal.value,
        io: internalOutput.io,
      }),
    ).toBe(cliExitCode.internal);
    const body = internalOutput.stdout.join('');
    expect(JSON.parse(body)).toMatchObject({ ok: false, error: { code: 'INTERNAL_ERROR' } });
    expect(body).not.toContain('private implementation detail');
  });

  it('keeps the runtime and documented JSON schemas identical', async () => {
    const output = memoryIo();
    const fixture = container();
    expect(
      await runCli({
        argv: ['--json', 'schema'],
        container: fixture.value,
        io: output.io,
      }),
    ).toBe(0);
    expect(JSON.parse(output.stdout.join(''))).toEqual({
      ok: true,
      data: { schema: cliOutputJsonSchema },
    });
    const documented = JSON.parse(
      await readFile(path.resolve('docs', 'schemas', 'cli-output.schema.json'), 'utf8'),
    ) as unknown;
    expect(documented).toEqual(cliOutputJsonSchema);
  });

  it('requires explicit restore confirmation in help', async () => {
    const restoreOutput = memoryIo();
    expect(
      await runCli({
        argv: ['backup', 'restore', '--help'],
        container: container().value,
        io: restoreOutput.io,
      }),
    ).toBe(0);
    expect(restoreOutput.stdout.join('')).toContain('默认仅生成恢复计划');
    expect(restoreOutput.stdout.join('')).toContain('--confirm <token>');
  });
});
