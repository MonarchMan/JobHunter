import { EventEmitter } from 'node:events';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { onTestFinished, describe, expect, it } from 'vitest';
import {
  ClaudeCodeResearchExecutor,
  CodexLocalResearchExecutor,
  type CodexResearchChildProcess,
  type CodexResearchSpawn,
  type CodexResearchSpawnOptions,
} from '@jobhunter/user/tasks/codex-research-executor';
import { researchBrief, researchInput, researchBundle } from '../fixtures/research-brief.js';

/** 构造测试输入或执行断言的辅助逻辑。 */
interface SpawnCapture {
  readonly command: string;
  readonly args: readonly string[];
  readonly options: CodexResearchSpawnOptions;
  prompt: string;
  schema: unknown;
}

/** 构造测试输入或执行断言的辅助逻辑。 */
class FakeChild extends EventEmitter implements CodexResearchChildProcess {
  public readonly pid: number | undefined = 987_654_321;
  public readonly stdin = new PassThrough();
  public readonly stdout = new PassThrough();
  public readonly stderr = new PassThrough();
  public readonly killedSignals: NodeJS.Signals[] = [];

  /** 执行测试替身或时钟的操作。 */
  public kill(signal: NodeJS.Signals = 'SIGTERM'): boolean {
    this.killedSignals.push(signal);
    return true;
  }
}

/** 每次启动使用新的隔离工作区。 */
async function temporaryRoot(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'jobhunter-codex-executor-test-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

/** 构造测试输入或执行断言的辅助逻辑。 */
function argumentAfter(args: readonly string[], key: string): string {
  const index = args.indexOf(key);
  const value = index < 0 ? undefined : args[index + 1];
  if (!value) throw new Error(`Missing ${key} process argument.`);
  return value;
}

/** 构造测试输入或执行断言的辅助逻辑。 */
function input(
  overrides: Partial<Parameters<CodexLocalResearchExecutor['execute']>[0]> = {},
): Parameters<CodexLocalResearchExecutor['execute']>[0] {
  return {
    ...researchInput,
    brief: { ...researchBrief, maxSources: 1 },
    outputSchema: { type: 'object', additionalProperties: false },
    collectionPlan: { ...researchInput.collectionPlan, maximumSources: 1 },
    maximumOutputBytes: 1024,
    timeoutMs: 2_000,
    ...overrides,
  };
}

/** 模拟 Codex 读写隔离文件和 Claude 使用标准输出的两种交付方式。 */
function successfulSpawn(
  bundleText: string,
  onCapture: (capture: SpawnCapture) => void,
  diagnostic = '',
): CodexResearchSpawn {
  return (command, args, options) => {
    const child = new FakeChild();
    const capture: SpawnCapture = {
      command,
      args: [...args],
      options,
      prompt: '',
      schema: null,
    };
    child.stdin.on('data', (chunk: Buffer) => {
      capture.prompt += chunk.toString('utf8');
    });
    child.stdin.once('finish', () => {
      void (async () => {
        if (args.includes('--output-schema')) {
          capture.schema = JSON.parse(
            await readFile(argumentAfter(args, '--output-schema'), 'utf8'),
          ) as unknown;
          await writeFile(argumentAfter(args, '--output-last-message'), bundleText, 'utf8');
          child.stdout.end('final response captured');
        } else child.stdout.end(bundleText);
        child.stderr.end(diagnostic);
        onCapture(capture);
        child.emit('exit', 0, null);
      })().catch((error: unknown) => {
        child.emit('error', error instanceof Error ? error : new Error('Fixture failed.'));
      });
    });
    return child;
  };
}

const bundle = JSON.stringify(researchBundle());
describe('CodexLocalResearchExecutor', () => {
  it('uses the constrained command, stdin prompt, minimal environment and isolated files', async () => {
    const root = await temporaryRoot();
    let capture: SpawnCapture | null = null;
    const executor = new CodexLocalResearchExecutor({
      command: '/fixture/codex',
      temporaryRoot: root,
      platform: 'darwin',
      environment: {
        PATH: '/fixture/bin',
        HOME: '/Users/fixture',
        CODEX_HOME: '/Users/fixture/.codex',
        LANG: 'en_US.UTF-8',
        API_KEY: 'must-not-be-inherited',
      },
      spawn: successfulSpawn(bundle, (value) => {
        capture = value;
      }),
    });

    const result = await executor.execute(input(), new AbortController().signal);
    const launched = capture as SpawnCapture | null;
    if (!launched) throw new Error('Expected the Codex fixture process to launch.');
    const schemaPath = argumentAfter(launched.args, '--output-schema');
    const resultPath = argumentAfter(launched.args, '--output-last-message');

    expect(launched.command).toBe('/fixture/codex');
    expect(executor).not.toHaveProperty('supportedPromptVersions');
    expect(executor.capabilitySummary).toMatchObject({
      liveWebSearch: true,
      browserTools: [],
      sandbox: 'web-search-only-local-process',
    });
    expect(launched.args).toEqual([
      '--search',
      '--strict-config',
      '--ask-for-approval',
      'never',
      '--config',
      'shell_environment_policy.inherit=none',
      ...[
        'apps',
        'auth_elicitation',
        'browser_use',
        'browser_use_external',
        'browser_use_full_cdp_access',
        'computer_use',
        'goals',
        'guardian_approval',
        'hooks',
        'image_generation',
        'in_app_browser',
        'in_app_chat',
        'in_app_dictation',
        'in_app_updates',
        'multi_agent',
        'plugin_sharing',
        'plugins',
        'remote_plugin',
        'shell_snapshot',
        'shell_tool',
        'skill_mcp_dependency_install',
        'skill_search',
        'tool_call_mcp_elicitation',
        'tool_suggest',
        'unified_exec',
        'view_image',
        'workspace_dependencies',
      ].flatMap((feature) => ['--disable', feature]),
      'exec',
      '--ephemeral',
      '--skip-git-repo-check',
      '--ignore-rules',
      '--ignore-user-config',
      '--sandbox',
      'read-only',
      '--output-schema',
      schemaPath,
      '--output-last-message',
      resultPath,
      '-C',
      launched.options.cwd,
      '-',
    ]);
    expect(launched.options).toMatchObject({
      cwd: path.dirname(schemaPath),
      shell: false,
      detached: true,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    expect(launched.options.env).toMatchObject({
      PATH: '/fixture/bin',
      HOME: '/Users/fixture',
      CODEX_HOME: '/Users/fixture/.codex',
      LANG: 'en_US.UTF-8',
      TMPDIR: launched.options.cwd,
      TMP: launched.options.cwd,
      TEMP: launched.options.cwd,
      NO_COLOR: '1',
      TERM: 'dumb',
    });
    expect(launched.options.env).not.toHaveProperty('API_KEY');
    expect(launched.prompt).toBe(input().prompt);
    expect(launched.schema).toEqual(input().outputSchema);
    expect(result).toEqual({
      bundleText: bundle,
      externalSessionId: null,
      diagnosticSummary: null,
    });
    await expect(access(launched.options.cwd)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('maps a missing executable to a safe missing error and removes its workspace', async () => {
    const root = await temporaryRoot();
    const directories: string[] = [];
    const executor = new CodexLocalResearchExecutor({
      temporaryRoot: root,
      spawn: (_command, _args, options) => {
        directories.push(options.cwd);
        const child = new FakeChild();
        queueMicrotask(() => {
          child.emit(
            'error',
            Object.assign(new Error('contains a private executable path'), { code: 'ENOENT' }),
          );
        });
        return child;
      },
    });

    await expect(executor.execute(input(), new AbortController().signal)).rejects.toMatchObject({
      category: 'missing',
      message: 'Codex CLI is not installed or is not available on PATH.',
    });
    const directory = directories[0];
    if (!directory) throw new Error('Expected an isolated directory.');
    await expect(access(directory)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.each([
    [
      'error: unknown feature shell_tool',
      2,
      'Codex CLI does not support the required restricted research configuration.',
    ],
    [
      'failed to open state DB: attempt to write a readonly database',
      1,
      'Codex CLI cannot access its local authentication or state directory.',
    ],
  ] as const)('rejects unsafe local configuration %s', async (stderr, exit, message) => {
    const executor = new CodexLocalResearchExecutor({
      temporaryRoot: await temporaryRoot(),
      spawn: () => {
        const child = new FakeChild();
        child.stdin.resume();
        queueMicrotask(() => {
          child.stdout.end();
          child.stderr.end(stderr);
          child.emit('exit', exit, null);
        });
        return child;
      },
    });
    await expect(executor.execute(input(), new AbortController().signal)).rejects.toMatchObject({
      category: 'invalid_config',
      message,
    });
  });

  it('rejects an oversized result file without returning untrusted content', async () => {
    const root = await temporaryRoot();
    const directories: string[] = [];
    const executor = new CodexLocalResearchExecutor({
      temporaryRoot: root,
      spawn: successfulSpawn(JSON.stringify({ value: 'x'.repeat(100) }), (capture) => {
        directories.push(capture.options.cwd);
      }),
    });

    await expect(
      executor.execute(input({ maximumOutputBytes: 32 }), new AbortController().signal),
    ).rejects.toMatchObject({
      category: 'permanent',
      message: 'Codex research result exceeded the configured size limit.',
    });
    const directory = directories[0];
    if (!directory) throw new Error('Expected an isolated directory.');
    await expect(access(directory)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.each([
    ['cancel', 'SIGKILL', { category: 'cancelled' }],
    ['cancel', 'SIGTERM', { category: 'cancelled' }],
    [
      'timeout',
      'SIGKILL',
      { category: 'temporary', message: 'Codex research execution timed out.' },
    ],
    [
      'diagnostics',
      'SIGTERM',
      {
        category: 'permanent',
        message: 'Codex research process diagnostic output exceeded the configured size limit.',
      },
    ],
  ] as const)(
    'kills the whole process group on %s even if the leader exits on %s',
    async (trigger, exitOn, error) => {
      const child = new FakeChild();
      const signals: NodeJS.Signals[] = [];
      const started = Promise.withResolvers<undefined>();
      const executor = new CodexLocalResearchExecutor({
        temporaryRoot: await temporaryRoot(),
        platform: 'darwin',
        diagnosticLimitBytes: 8,
        terminationGraceMs: 5,
        spawn: () => {
          started.resolve(undefined);
          return child;
        },
        signalProcess: (_process, signal) => {
          signals.push(signal);
          if (signal === exitOn)
            queueMicrotask(() => {
              child.emit('exit', null, signal);
            });
        },
      });
      const controller = new AbortController();
      const execution = executor.execute(
        input(trigger === 'timeout' ? { timeoutMs: 10 } : {}),
        controller.signal,
      );
      await started.promise;
      if (trigger === 'cancel') controller.abort();
      if (trigger === 'diagnostics')
        child.stderr.write('sensitive-diagnostic-that-must-not-be-returned');
      await expect(execution).rejects.toMatchObject(error);
      expect(signals).toEqual(['SIGTERM', 'SIGKILL']);
    },
  );
  it('keeps only a bounded diagnostic excerpt without stopping a successful process', async () => {
    const root = await temporaryRoot();
    const diagnostic = 'x'.repeat(70 * 1024);
    const executor = new CodexLocalResearchExecutor({
      temporaryRoot: root,
      spawn: successfulSpawn(
        bundle,
        ({ command, options }) => {
          expect(command).toBe('codex');
          expect(options.cwd).toContain('jobhunter-codex-research-');
        },
        diagnostic,
      ),
    });

    await expect(executor.execute(input(), new AbortController().signal)).resolves.toMatchObject({
      bundleText: bundle,
      diagnosticSummary: `Codex emitted ${String(Buffer.byteLength(diagnostic))} bytes of diagnostic output.`,
    });
  });

  it('allows only one Codex research process across executor instances in a Worker', async () => {
    const root = await temporaryRoot();
    const launches: { readonly args: readonly string[]; readonly child: FakeChild }[] = [];
    const firstStarted = Promise.withResolvers<undefined>();
    const secondStarted = Promise.withResolvers<undefined>();
    const spawn: CodexResearchSpawn = (_command, args) => {
      const child = new FakeChild();
      launches.push({ args: [...args], child });
      if (launches.length === 1) firstStarted.resolve(undefined);
      if (launches.length === 2) secondStarted.resolve(undefined);
      child.stdin.resume();
      return child;
    };
    const firstExecutor = new CodexLocalResearchExecutor({ temporaryRoot: root, spawn });
    const secondExecutor = new CodexLocalResearchExecutor({ temporaryRoot: root, spawn });

    const first = firstExecutor.execute(input(), new AbortController().signal);
    await firstStarted.promise;
    const second = secondExecutor.execute(
      input({ requestId: '018f0000-0000-7000-8000-000000000025' }),
      new AbortController().signal,
    );
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
    expect(launches).toHaveLength(1);

    for (const [index, execution] of [first, second].entries()) {
      if (index === 1) await secondStarted.promise;
      expect(launches).toHaveLength(index + 1);
      const launch = launches[index];
      if (!launch) throw new Error('Expected Codex process');
      await writeFile(
        argumentAfter(launch.args, '--output-last-message'),
        JSON.stringify({ result: index + 1 }),
      );
      launch.child.emit('exit', 0, null);
      await execution;
    }
  });
});

describe('ClaudeCodeResearchExecutor', () => {
  it('只开放网页工具并接受单层 JSON 围栏', async () => {
    const root = await temporaryRoot();
    let capture: SpawnCapture | null = null;

    const executor = new ClaudeCodeResearchExecutor({
      command: '/fixture/claude',
      temporaryRoot: root,
      platform: 'darwin',
      environment: {
        PATH: '/fixture/bin',
        HOME: '/Users/fixture',
        LANG: 'en_US.UTF-8',
        API_KEY: 'must-not-be-inherited',
      },
      spawn: successfulSpawn(`\`\`\`json\n${bundle}\n\`\`\``, (value) => {
        capture = value;
      }),
    });

    const result = await executor.execute(
      input({ maximumOutputBytes: 4_096 }),
      new AbortController().signal,
    );
    const launched = capture as SpawnCapture | null;
    if (!launched) throw new Error('Expected the Claude fixture process to launch.');

    expect(launched.command).toBe('/fixture/claude');
    expect(launched.args).toContain('--safe-mode');
    expect(launched.args).not.toContain('--restricted');
    expect(argumentAfter(launched.args, '--permission-mode')).toBe('auto');
    expect(argumentAfter(launched.args, '--tools')).toBe('WebSearch,WebFetch');
    expect(launched.args).not.toContain('Bash');
    expect(launched.args).not.toContain('Read');
    expect(launched.prompt).toContain('输出 JSON Schema');
    expect(launched.options.env).not.toHaveProperty('API_KEY');
    expect(JSON.parse(result.bundleText)).toMatchObject({
      schemaVersion: 'community-research-bundle@v2',
    });
  });
});
