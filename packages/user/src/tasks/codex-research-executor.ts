import { spawn as nodeSpawn } from 'node:child_process';
import { constants } from 'node:fs';
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type {
  ExternalResearchExecutor,
  ExternalResearchInput,
  ExternalResearchOutput,
} from '@jobhunter/user/ports/index';
import { ExternalResearchExecutorError } from '@jobhunter/user/ports/index';
import { communityResearchBundleSchema } from '@jobhunter/user/domain';
import { readPromptMarkdown, renderPromptMarkdown } from '@jobhunter/common/agent';
import type { Readable, Writable } from 'node:stream';
export {
  collectBrowserResearchEvidence,
  finalizeBrowserResearchBundle,
  type BrowserResearchTraceEntry,
  type CollectedBrowserResearchEvidence,
} from './research-browser-evidence.js';

/** Claude Code 通过提示词接收输出契约；其他执行器仍使用各自的协议。 */
const outputSchemaTemplate = readPromptMarkdown(import.meta.url, 'research-output-schema.md');

/** Worker 运行时使用的类型约束。 */
export interface CodexResearchChildProcess {
  readonly pid?: number | undefined;
  readonly stdin: Writable;
  readonly stdout: Readable;
  readonly stderr: Readable;
  once(event: 'error', listener: (error: Error) => void): this;
  once(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
  kill(signal?: NodeJS.Signals): boolean;
}

/** Worker 运行时数据结构或执行契约。 */
export interface CodexResearchSpawnOptions {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly shell: false;
  readonly detached: boolean;
  readonly windowsHide: true;
  readonly stdio: readonly ['pipe', 'pipe', 'pipe'];
}

/** Worker 运行时数据结构或执行契约。 */
export type CodexResearchSpawn = (
  command: string,
  args: readonly string[],
  options: CodexResearchSpawnOptions,
) => CodexResearchChildProcess;

/** Worker 运行时使用的类型约束。 */
type ProcessStopReason = 'cancelled' | 'timeout' | 'stdout_limit' | 'stderr_limit' | 'stdin_error';

/** Worker 运行时使用的类型约束。 */
interface ProcessCompletion {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stopReason: ProcessStopReason | null;
  readonly stdout: BoundedCapture;
  readonly stderr: BoundedCapture;
}

/** Worker 运行时使用的类型约束。 */
export interface CodexResearchExecutorOptions {
  readonly command?: string;
  readonly spawn?: CodexResearchSpawn;
  readonly temporaryRoot?: string;
  readonly environment?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  readonly diagnosticLimitBytes?: number;
  readonly terminationGraceMs?: number;
  readonly signalProcess?: (child: CodexResearchChildProcess, signal: NodeJS.Signals) => void;
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
export type CodexLocalResearchExecutorOptions = CodexResearchExecutorOptions;

/** Claude Code 联网研究执行器的进程依赖。 */
export type ClaudeCodeResearchExecutorOptions = CodexResearchExecutorOptions;

/** Worker 运行时数据结构或执行契约。 */
interface PreparedCodexResearchExecution {
  readonly nativeWebSearch: boolean;
  readonly prompt: string;
  readonly configArguments: readonly string[];
  readonly environmentVariables: Readonly<Record<string, string>>;
  finalizeBundle(bundleText: string): Promise<string> | string;
  close(): Promise<void> | void;
}

const maximumConfiguredOutputBytes = 16 * 1024 * 1024;
const maximumConfiguredTimeoutMs = 60 * 60_000;
const defaultDiagnosticCaptureBytes = 64 * 1024;
const defaultDiagnosticLimitBytes = maximumConfiguredOutputBytes;
const defaultTerminationGraceMs = 1_000;

const inheritedEnvironmentKeys = [
  'PATH',
  'HOME',
  'CODEX_HOME',
  'LANG',
  'LC_ALL',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'SYSTEMROOT',
  'WINDIR',
  'COMSPEC',
  'PATHEXT',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
] as const;

// The native executor gets only web search; the browser-assisted executor gets only its explicit
// MCP allowlist. Disabling every local or extensible feature prevents untrusted page content from
// turning the user's machine into an input source; read-only alone limits writes but not reads.
const disabledAgentFeatures = [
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
] as const;

/** Worker 运行时数据结构或执行契约。 */
type ExecutionGateRelease = () => void;

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
interface ExecutionGateWaiter {
  readonly signal: AbortSignal;
  readonly onAbort: () => void;
  readonly resolve: (release: ExecutionGateRelease) => void;
  readonly reject: (error: ExternalResearchExecutorError) => void;
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
class SingleExecutionGate {
  readonly #waiters: ExecutionGateWaiter[] = [];
  #active = false;

  public acquire(signal: AbortSignal): Promise<ExecutionGateRelease> {
    if (signal.aborted) return Promise.reject(this.#cancelled());
    if (!this.#active) {
      this.#active = true;
      return Promise.resolve(this.#releaseOnce());
    }
    return new Promise((resolve, reject) => {
      const waiter: ExecutionGateWaiter = {
        signal,
        resolve,
        reject,
        onAbort: () => {
          const index = this.#waiters.indexOf(waiter);
          if (index < 0) return;
          this.#waiters.splice(index, 1);
          reject(this.#cancelled());
        },
      };
      this.#waiters.push(waiter);
      signal.addEventListener('abort', waiter.onAbort, { once: true });
    });
  }

  /** 处理Worker类内部的辅助逻辑。 */
  #releaseOnce(): ExecutionGateRelease {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.#dispatch();
    };
  }

  /** 处理Worker类内部的辅助逻辑。 */
  #dispatch(): void {
    const next = this.#waiters.shift();
    if (!next) {
      this.#active = false;
      return;
    }
    next.signal.removeEventListener('abort', next.onAbort);
    if (next.signal.aborted) {
      next.reject(this.#cancelled());
      this.#dispatch();
      return;
    }
    next.resolve(this.#releaseOnce());
  }

  /** 处理Worker类内部的辅助逻辑。 */
  #cancelled(): ExternalResearchExecutorError {
    return new ExternalResearchExecutorError(
      'cancelled',
      'Codex research execution was cancelled.',
    );
  }
}

const codexExecutionGate = new SingleExecutionGate();

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
class BoundedCapture {
  readonly #captureLimit: number;
  readonly #receivedLimit: number;
  readonly #chunks: Buffer[] = [];
  #storedBytes = 0;
  #receivedBytes = 0;

  /** 执行Worker组件对外暴露的操作。 */
  public constructor(captureLimit: number, receivedLimit = captureLimit) {
    this.#captureLimit = captureLimit;
    this.#receivedLimit = receivedLimit;
  }

  /** 执行Worker组件对外暴露的操作。 */
  public append(value: unknown): boolean {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(String(value));
    this.#receivedBytes += chunk.byteLength;
    const remaining = Math.max(0, this.#captureLimit - this.#storedBytes);
    if (remaining > 0) {
      const stored = chunk.byteLength <= remaining ? chunk : chunk.subarray(0, remaining);
      this.#chunks.push(stored);
      this.#storedBytes += stored.byteLength;
    }
    return this.#receivedBytes <= this.#receivedLimit;
  }

  public get receivedBytes(): number {
    return this.#receivedBytes;
  }

  /** 执行Worker组件对外暴露的操作。 */
  public text(): string {
    return Buffer.concat(this.#chunks, this.#storedBytes).toString('utf8');
  }
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function defaultSpawn(
  command: string,
  args: readonly string[],
  options: CodexResearchSpawnOptions,
): CodexResearchChildProcess {
  return nodeSpawn(command, [...args], {
    cwd: options.cwd,
    env: options.env,
    shell: options.shell,
    detached: options.detached,
    windowsHide: options.windowsHide,
    stdio: [...options.stdio],
  });
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function errorCode(error: unknown): string | null {
  return error instanceof Error && 'code' in error && typeof error.code === 'string'
    ? error.code
    : null;
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function spawnError(error: unknown): ExternalResearchExecutorError {
  const code = errorCode(error);
  if (code === 'ENOENT') {
    return new ExternalResearchExecutorError(
      'missing',
      'Codex CLI is not installed or is not available on PATH.',
    );
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return new ExternalResearchExecutorError(
      'invalid_config',
      'Codex CLI cannot be executed with the current local permissions.',
    );
  }
  return new ExternalResearchExecutorError('temporary', 'Codex research process could not start.');
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function validatePositiveInteger(value: number, maximum: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new ExternalResearchExecutorError('invalid_config', `${name} is invalid.`);
  }
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function assertNotCancelled(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new ExternalResearchExecutorError('cancelled', 'Codex research execution was cancelled.');
  }
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function minimalEnvironment(
  source: NodeJS.ProcessEnv,
  directory: string,
  additions: Readonly<Record<string, string>> = {},
): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {};
  for (const key of inheritedEnvironmentKeys) {
    const value = source[key];
    if (value !== undefined) environment[key] = value;
  }
  environment.TMPDIR = directory;
  environment.TMP = directory;
  environment.TEMP = directory;
  environment.NO_COLOR = '1';
  environment.TERM = 'dumb';
  Object.assign(environment, additions);
  return environment;
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function defaultSignalProcess(
  child: CodexResearchChildProcess,
  signal: NodeJS.Signals,
  platform: NodeJS.Platform,
): void {
  if (platform !== 'win32' && child.pid !== undefined) {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch {
      // The process may have exited before the signal or may not own a process group.
    }
  }
  try {
    child.kill(signal);
  } catch {
    // Termination is best-effort; the exit/error event remains the source of truth.
  }
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function classifyNonZeroExit(stderr: string): ExternalResearchExecutorError {
  if (
    /(?:unknown (?:feature|option)|unrecognized option|unexpected argument|invalid config|configuration error)/iu.test(
      stderr,
    )
  ) {
    return new ExternalResearchExecutorError(
      'invalid_config',
      'Codex CLI does not support the required restricted research configuration.',
    );
  }
  if (
    /(?:not logged in|login required|authentication|unauthorized|forbidden|\b401\b|\b403\b)/iu.test(
      stderr,
    )
  ) {
    return new ExternalResearchExecutorError(
      'invalid_config',
      'Codex CLI authentication or local configuration is unavailable.',
    );
  }
  if (
    /(?:operation not permitted|permission denied|attempt to write a readonly database|failed to (?:open|initialize) state)/iu.test(
      stderr,
    )
  ) {
    return new ExternalResearchExecutorError(
      'invalid_config',
      'Codex CLI cannot access its local authentication or state directory.',
    );
  }
  if (
    /(?:rate.?limit|temporar|timed?\s*out|network|connection|unavailable|\b429\b|\b5\d\d\b)/iu.test(
      stderr,
    )
  ) {
    return new ExternalResearchExecutorError(
      'temporary',
      'Codex research execution failed because a temporary dependency was unavailable.',
    );
  }
  return new ExternalResearchExecutorError(
    'permanent',
    'Codex research execution exited without producing a usable result.',
  );
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
async function readBoundedResult(filePath: string, maximumBytes: number): Promise<string> {
  let handle;
  try {
    handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      throw new ExternalResearchExecutorError(
        'permanent',
        'Codex research execution did not produce a result file.',
      );
    }
    throw new ExternalResearchExecutorError(
      'temporary',
      'Codex research result could not be opened safely.',
    );
  }
  try {
    const metadata = await handle.stat();
    if (!metadata.isFile()) {
      throw new ExternalResearchExecutorError(
        'permanent',
        'Codex research result is not a regular file.',
      );
    }
    if (metadata.size > maximumBytes) {
      throw new ExternalResearchExecutorError(
        'permanent',
        'Codex research result exceeded the configured size limit.',
      );
    }
    const bytes = await handle.readFile();
    if (bytes.byteLength > maximumBytes) {
      throw new ExternalResearchExecutorError(
        'permanent',
        'Codex research result exceeded the configured size limit.',
      );
    }
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new ExternalResearchExecutorError(
        'permanent',
        'Codex research result is not valid UTF-8.',
      );
    }
    if (!text.trim()) {
      throw new ExternalResearchExecutorError('permanent', 'Codex research result is empty.');
    }
    try {
      JSON.parse(text);
    } catch {
      throw new ExternalResearchExecutorError(
        'permanent',
        'Codex research result is not valid JSON.',
      );
    }
    return text;
  } finally {
    await handle.close();
  }
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function waitForProcess(input: {
  readonly child: CodexResearchChildProcess;
  readonly prompt: string;
  readonly signal: AbortSignal;
  readonly timeoutMs: number;
  readonly stdoutLimitBytes: number;
  readonly stderrLimitBytes: number;
  readonly terminationGraceMs: number;
  readonly forceKillDetachedGroupAfterLeaderExit: boolean;
  readonly signalProcess: (child: CodexResearchChildProcess, signal: NodeJS.Signals) => void;
}): Promise<ProcessCompletion> {
  return new Promise((resolve, reject) => {
    const stdout = new BoundedCapture(input.stdoutLimitBytes);
    const stderr = new BoundedCapture(
      Math.min(defaultDiagnosticCaptureBytes, input.stderrLimitBytes),
      input.stderrLimitBytes,
    );
    let settled = false;
    let stopReason: ProcessStopReason | null = null;
    let forceTimer: NodeJS.Timeout | null = null;
    let pendingResult:
      | {
          readonly kind: 'exit';
          readonly code: number | null;
          readonly signal: NodeJS.Signals | null;
        }
      | { readonly kind: 'error'; readonly error: Error }
      | null = null;

    const cleanup = (): void => {
      clearTimeout(timeoutTimer);
      if (forceTimer) clearTimeout(forceTimer);
      input.signal.removeEventListener('abort', onAbort);
    };
    const settle = (
      result:
        | {
            readonly kind: 'exit';
            readonly code: number | null;
            readonly signal: NodeJS.Signals | null;
          }
        | { readonly kind: 'error'; readonly error: Error },
    ): void => {
      if (settled) return;
      settled = true;
      cleanup();
      if (result.kind === 'error') {
        if (stopReason !== null && stopReason !== 'stdin_error') {
          resolve({ code: null, signal: null, stopReason, stdout, stderr });
        } else {
          reject(result.error);
        }
      } else resolve({ ...result, stopReason, stdout, stderr });
    };
    const finish = (
      result:
        | {
            readonly kind: 'exit';
            readonly code: number | null;
            readonly signal: NodeJS.Signals | null;
          }
        | { readonly kind: 'error'; readonly error: Error },
    ): void => {
      if (settled) return;
      if (
        stopReason !== null &&
        input.forceKillDetachedGroupAfterLeaderExit &&
        forceTimer !== null
      ) {
        pendingResult = result;
        return;
      }
      settle(result);
    };
    const stop = (reason: ProcessStopReason): void => {
      if (settled || stopReason !== null) return;
      stopReason = reason;
      forceTimer = setTimeout(() => {
        forceTimer = null;
        if (settled) return;
        input.signalProcess(input.child, 'SIGKILL');
        const result = pendingResult;
        pendingResult = null;
        if (result) settle(result);
      }, input.terminationGraceMs);
      input.signalProcess(input.child, 'SIGTERM');
    };
    const onAbort = (): void => {
      stop('cancelled');
    };
    const timeoutTimer = setTimeout(() => {
      stop('timeout');
    }, input.timeoutMs);

    input.signal.addEventListener('abort', onAbort, { once: true });
    input.child.stdout.on('data', (chunk: unknown) => {
      if (!stdout.append(chunk)) stop('stdout_limit');
    });
    input.child.stderr.on('data', (chunk: unknown) => {
      if (!stderr.append(chunk)) stop('stderr_limit');
    });
    input.child.once('error', (error) => {
      finish({ kind: 'error', error });
    });
    input.child.once('exit', (code, signal) => {
      finish({ kind: 'exit', code, signal });
    });
    input.child.stdin.once('error', () => {
      stop('stdin_error');
    });
    if (input.signal.aborted) onAbort();
    try {
      input.child.stdin.end(input.prompt, 'utf8');
    } catch {
      stop('stdin_error');
    }
  });
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
abstract class BaseCodexResearchExecutor implements ExternalResearchExecutor {
  public abstract readonly key: ExternalResearchExecutor['key'];
  public abstract readonly version: string;
  public abstract readonly capabilitySummary: ExternalResearchExecutor['capabilitySummary'];

  readonly #command: string;
  readonly #spawn: CodexResearchSpawn;
  readonly #temporaryRoot: string;
  readonly #environment: NodeJS.ProcessEnv;
  readonly #platform: NodeJS.Platform;
  readonly #diagnosticLimitBytes: number;
  readonly #terminationGraceMs: number;
  readonly #signalProcess: (child: CodexResearchChildProcess, signal: NodeJS.Signals) => void;

  /** 执行Worker组件对外暴露的操作。 */
  public constructor(options: CodexResearchExecutorOptions = {}) {
    this.#command = options.command?.trim() ?? 'codex';
    if (!this.#command) {
      throw new ExternalResearchExecutorError('invalid_config', 'Codex command is empty.');
    }
    this.#spawn = options.spawn ?? defaultSpawn;
    this.#temporaryRoot = path.resolve(options.temporaryRoot ?? tmpdir());
    this.#environment = options.environment ?? process.env;
    this.#platform = options.platform ?? process.platform;
    this.#diagnosticLimitBytes = options.diagnosticLimitBytes ?? defaultDiagnosticLimitBytes;
    this.#terminationGraceMs = options.terminationGraceMs ?? defaultTerminationGraceMs;
    validatePositiveInteger(
      this.#diagnosticLimitBytes,
      maximumConfiguredOutputBytes,
      'Codex diagnostic limit',
    );
    validatePositiveInteger(this.#terminationGraceMs, 60_000, 'Codex termination grace period');
    this.#signalProcess =
      options.signalProcess ??
      ((child, signal) => {
        defaultSignalProcess(child, signal, this.#platform);
      });
  }

  protected abstract prepareExecution(
    input: ExternalResearchInput,
    signal: AbortSignal,
  ): Promise<PreparedCodexResearchExecution>;

  /** 执行Worker组件对外暴露的操作。 */
  public async execute(
    input: ExternalResearchInput,
    signal: AbortSignal,
  ): Promise<ExternalResearchOutput> {
    // 1、校验输出/超时边界；2、准备 Prompt 和临时目录；3、串行运行 Codex；4、限制输出并分类退出原因。
    validatePositiveInteger(
      input.maximumOutputBytes,
      maximumConfiguredOutputBytes,
      'Codex result size limit',
    );
    validatePositiveInteger(input.timeoutMs, maximumConfiguredTimeoutMs, 'Codex timeout');
    if (!input.prompt.trim()) {
      throw new ExternalResearchExecutorError('invalid_config', 'Codex research prompt is empty.');
    }
    assertNotCancelled(signal);

    const release = await codexExecutionGate.acquire(signal);
    try {
      assertNotCancelled(signal);
      return await this.#executeExclusive(input, signal);
    } finally {
      release();
    }
  }

  async #executeExclusive(
    input: ExternalResearchInput,
    signal: AbortSignal,
  ): Promise<ExternalResearchOutput> {
    let directory: string;
    try {
      directory = await mkdtemp(path.join(this.#temporaryRoot, 'jobhunter-codex-research-'));
    } catch {
      throw new ExternalResearchExecutorError(
        'temporary',
        'Codex research workspace could not be created.',
      );
    }

    let output: ExternalResearchOutput | null = null;
    let failure: unknown = null;
    try {
      output = await this.#executeInDirectory(input, signal, directory);
    } catch (error) {
      failure = error;
    }
    try {
      await rm(directory, { recursive: true, force: true });
    } catch {
      if (failure === null) {
        failure = new ExternalResearchExecutorError(
          'temporary',
          'Codex research workspace could not be cleaned up.',
        );
      }
    }
    if (failure !== null) {
      if (failure instanceof ExternalResearchExecutorError || failure instanceof AggregateError) {
        throw failure;
      }
      throw spawnError(failure);
    }
    if (!output) {
      throw new ExternalResearchExecutorError(
        'permanent',
        'Codex research execution produced no output.',
      );
    }
    return output;
  }

  async #executeInDirectory(
    input: ExternalResearchInput,
    signal: AbortSignal,
    directory: string,
  ): Promise<ExternalResearchOutput> {
    const schemaPath = path.join(directory, 'schema.json');
    const resultPath = path.join(directory, 'result.json');
    try {
      await writeFile(schemaPath, JSON.stringify(input.outputSchema), {
        encoding: 'utf8',
        flag: 'wx',
        mode: 0o600,
      });
    } catch {
      throw new ExternalResearchExecutorError(
        'temporary',
        'Codex research schema could not be prepared.',
      );
    }

    const prepared = await this.prepareExecution(input, signal);
    let output: ExternalResearchOutput | null = null;
    let failure: unknown = null;
    try {
      output = await this.#runPreparedExecution(
        input,
        signal,
        directory,
        schemaPath,
        resultPath,
        prepared,
      );
    } catch (error) {
      failure = error;
    }
    try {
      await prepared.close();
    } catch (error) {
      const cleanupFailure =
        error instanceof ExternalResearchExecutorError
          ? error
          : new ExternalResearchExecutorError(
              'temporary',
              'Codex research support process could not be cleaned up.',
            );
      failure =
        failure === null
          ? cleanupFailure
          : new AggregateError(
              [failure, cleanupFailure],
              'Codex research execution failed and support cleanup also failed.',
            );
    }
    if (failure !== null) throw failure instanceof Error ? failure : spawnError(failure);
    if (!output) {
      throw new ExternalResearchExecutorError(
        'permanent',
        'Codex research execution produced no output.',
      );
    }
    return output;
  }

  async #runPreparedExecution(
    input: ExternalResearchInput,
    signal: AbortSignal,
    directory: string,
    schemaPath: string,
    resultPath: string,
    prepared: PreparedCodexResearchExecution,
  ): Promise<ExternalResearchOutput> {
    assertNotCancelled(signal);

    const disabledFeatureArguments = disabledAgentFeatures.flatMap((feature) => [
      '--disable',
      feature,
    ]);
    const args = [
      ...(prepared.nativeWebSearch ? ['--search'] : []),
      '--strict-config',
      '--ask-for-approval',
      'never',
      '--config',
      'shell_environment_policy.inherit=none',
      ...prepared.configArguments,
      ...disabledFeatureArguments,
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
      directory,
      '-',
    ] as const;
    let child: CodexResearchChildProcess;
    try {
      child = this.#spawn(this.#command, args, {
        cwd: directory,
        env: minimalEnvironment(this.#environment, directory, prepared.environmentVariables),
        shell: false,
        detached: this.#platform !== 'win32',
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      throw spawnError(error);
    }

    let completion: ProcessCompletion;
    try {
      completion = await waitForProcess({
        child,
        prompt: prepared.prompt,
        signal,
        timeoutMs: input.timeoutMs,
        stdoutLimitBytes: input.maximumOutputBytes,
        stderrLimitBytes: this.#diagnosticLimitBytes,
        terminationGraceMs: this.#terminationGraceMs,
        forceKillDetachedGroupAfterLeaderExit: this.#platform !== 'win32',
        signalProcess: this.#signalProcess,
      });
    } catch (error) {
      throw spawnError(error);
    }
    if (completion.stopReason === 'cancelled') {
      throw new ExternalResearchExecutorError(
        'cancelled',
        'Codex research execution was cancelled.',
      );
    }
    if (completion.stopReason === 'timeout') {
      throw new ExternalResearchExecutorError('temporary', 'Codex research execution timed out.');
    }
    if (completion.stopReason === 'stdout_limit') {
      throw new ExternalResearchExecutorError(
        'permanent',
        'Codex research process standard output exceeded the configured size limit.',
      );
    }
    if (completion.stopReason === 'stderr_limit') {
      throw new ExternalResearchExecutorError(
        'permanent',
        'Codex research process diagnostic output exceeded the configured size limit.',
      );
    }
    if (completion.stopReason === 'stdin_error') {
      throw new ExternalResearchExecutorError(
        'temporary',
        'Codex research prompt could not be delivered to the local process.',
      );
    }
    if (completion.code !== 0 || completion.signal !== null) {
      throw classifyNonZeroExit(completion.stderr.text());
    }

    const bundleText = await readBoundedResult(resultPath, input.maximumOutputBytes);
    const finalizedBundleText = await prepared.finalizeBundle(bundleText);
    return {
      bundleText: finalizedBundleText,
      externalSessionId: null,
      diagnosticSummary:
        completion.stderr.receivedBytes > 0
          ? `Codex emitted ${String(completion.stderr.receivedBytes)} bytes of diagnostic output.`
          : null,
    };
  }
}

/** 仅使用本地 Codex CLI 的研究执行器。 */
export class CodexLocalResearchExecutor extends BaseCodexResearchExecutor {
  public readonly key = 'codex-local' as const;
  public readonly version = 'v1' as const;
  public readonly capabilitySummary = Object.freeze({
    liveWebSearch: true,
    browserTools: Object.freeze([]),
    sandbox: 'web-search-only-local-process' as const,
  });

  /** 处理Worker类内部的辅助逻辑。 */
  protected prepareExecution(
    input: ExternalResearchInput,
  ): Promise<PreparedCodexResearchExecution> {
    return Promise.resolve({
      nativeWebSearch: true,
      prompt: input.prompt,
      configArguments: [],
      environmentVariables: {},
      finalizeBundle: (bundleText) => bundleText,
      close: () => undefined,
    });
  }
}

/** 移除 Claude 偶尔添加的单层 JSON Markdown 围栏，不接受围栏外正文。 */
function unwrapJsonFence(value: string): string {
  const trimmed = value.trim();
  const matched = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/iu.exec(trimmed);
  return matched?.[1]?.trim() ?? trimmed;
}

/** 将 Claude Code 退出诊断转换为稳定且不泄露原文的任务错误。 */
function classifyClaudeFailure(stderr: string): ExternalResearchExecutorError {
  if (
    /(?:not logged in|authentication|unauthorized|forbidden|api key|\b401\b|\b403\b)/iu.test(stderr)
  ) {
    return new ExternalResearchExecutorError(
      'invalid_config',
      'Claude Code authentication or local configuration is unavailable.',
    );
  }
  if (/(?:unknown option|invalid option|unrecognized|configuration error)/iu.test(stderr)) {
    return new ExternalResearchExecutorError(
      'invalid_config',
      'Claude Code does not support the required restricted research configuration.',
    );
  }
  if (
    /(?:rate.?limit|temporar|timed?\s*out|network|connection|unavailable|\b429\b|\b5\d\d\b)/iu.test(
      stderr,
    )
  ) {
    return new ExternalResearchExecutorError(
      'temporary',
      'Claude Code research is temporarily unavailable.',
    );
  }
  return new ExternalResearchExecutorError(
    'permanent',
    'Claude Code exited without producing a usable research result.',
  );
}

/** 使用 Claude Code 内建网页工具自行联网研究，不授予本地工具能力。 */
export class ClaudeCodeResearchExecutor implements ExternalResearchExecutor {
  public readonly key = 'claude-local' as const;
  public readonly version = 'v1' as const;
  public readonly capabilitySummary = Object.freeze({
    liveWebSearch: true,
    browserTools: Object.freeze([]),
    sandbox: 'web-search-only-local-process' as const,
  });

  readonly #command: string;
  readonly #spawn: CodexResearchSpawn;
  readonly #temporaryRoot: string;
  readonly #environment: NodeJS.ProcessEnv;
  readonly #platform: NodeJS.Platform;
  readonly #diagnosticLimitBytes: number;
  readonly #terminationGraceMs: number;
  readonly #signalProcess: (child: CodexResearchChildProcess, signal: NodeJS.Signals) => void;

  public constructor(options: ClaudeCodeResearchExecutorOptions = {}) {
    this.#command = options.command?.trim() ?? 'claude';
    if (!this.#command) {
      throw new ExternalResearchExecutorError('invalid_config', 'Claude Code command is empty.');
    }
    this.#spawn = options.spawn ?? defaultSpawn;
    this.#temporaryRoot = path.resolve(options.temporaryRoot ?? tmpdir());
    this.#environment = options.environment ?? process.env;
    this.#platform = options.platform ?? process.platform;
    this.#diagnosticLimitBytes = options.diagnosticLimitBytes ?? defaultDiagnosticLimitBytes;
    this.#terminationGraceMs = options.terminationGraceMs ?? defaultTerminationGraceMs;
    this.#signalProcess =
      options.signalProcess ??
      ((child, signal) => {
        defaultSignalProcess(child, signal, this.#platform);
      });
  }

  /** 1、建立空临时工作区；2、只开放网页工具运行 Claude；3、校验并清理输出。 */
  public async execute(
    input: ExternalResearchInput,
    signal: AbortSignal,
  ): Promise<ExternalResearchOutput> {
    validatePositiveInteger(
      input.maximumOutputBytes,
      maximumConfiguredOutputBytes,
      'Claude result size limit',
    );
    validatePositiveInteger(input.timeoutMs, maximumConfiguredTimeoutMs, 'Claude timeout');
    assertNotCancelled(signal);
    const release = await codexExecutionGate.acquire(signal);
    let directory: string | null = null;
    try {
      directory = await mkdtemp(path.join(this.#temporaryRoot, 'jobhunter-claude-research-'));
      const contract = renderPromptMarkdown(outputSchemaTemplate, {
        schema: JSON.stringify(input.outputSchema),
      });
      const prompt = `${input.prompt}\n\n${contract}`;
      const args = [
        '--print',
        '--output-format',
        'text',
        '--safe-mode',
        '--no-chrome',
        '--strict-mcp-config',
        '--mcp-config',
        '{"mcpServers":{}}',
        '--disable-slash-commands',
        '--no-session-persistence',
        '--permission-mode',
        'auto',
        '--tools',
        'WebSearch,WebFetch',
      ] as const;
      let child: CodexResearchChildProcess;
      try {
        child = this.#spawn(this.#command, args, {
          cwd: directory,
          env: minimalEnvironment(this.#environment, directory),
          shell: false,
          detached: this.#platform !== 'win32',
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      } catch (error) {
        const code = errorCode(error);
        throw code === 'ENOENT'
          ? new ExternalResearchExecutorError(
              'missing',
              'Claude Code is not installed or is not available on PATH.',
            )
          : new ExternalResearchExecutorError(
              code === 'EACCES' || code === 'EPERM' ? 'invalid_config' : 'temporary',
              'Claude Code research process could not start.',
            );
      }
      const completion = await waitForProcess({
        child,
        prompt,
        signal,
        timeoutMs: input.timeoutMs,
        stdoutLimitBytes: input.maximumOutputBytes,
        stderrLimitBytes: this.#diagnosticLimitBytes,
        terminationGraceMs: this.#terminationGraceMs,
        forceKillDetachedGroupAfterLeaderExit: this.#platform !== 'win32',
        signalProcess: this.#signalProcess,
      });
      if (completion.stopReason === 'cancelled') {
        throw new ExternalResearchExecutorError('cancelled', 'Claude Code research was cancelled.');
      }
      if (completion.stopReason === 'timeout') {
        throw new ExternalResearchExecutorError('temporary', 'Claude Code research timed out.');
      }
      if (completion.stopReason === 'stdout_limit' || completion.stopReason === 'stderr_limit') {
        throw new ExternalResearchExecutorError(
          'permanent',
          'Claude Code research output exceeded the configured size limit.',
        );
      }
      if (completion.stopReason === 'stdin_error') {
        throw new ExternalResearchExecutorError(
          'temporary',
          'Claude Code research prompt could not be delivered.',
        );
      }
      if (completion.code !== 0 || completion.signal !== null) {
        throw classifyClaudeFailure(completion.stderr.text());
      }
      const bundleText = unwrapJsonFence(completion.stdout.text());
      let parsed: unknown;
      try {
        parsed = JSON.parse(bundleText) as unknown;
      } catch {
        throw new ExternalResearchExecutorError(
          'permanent',
          'Claude Code research result is not valid JSON.',
        );
      }
      const bundle = communityResearchBundleSchema.safeParse(parsed);
      if (!bundle.success) {
        throw new ExternalResearchExecutorError(
          'permanent',
          'Claude Code research result does not match the research schema.',
        );
      }
      return {
        bundleText: JSON.stringify(bundle.data),
        externalSessionId: null,
        diagnosticSummary:
          completion.stderr.receivedBytes > 0
            ? `Claude Code emitted ${String(completion.stderr.receivedBytes)} bytes of diagnostic output.`
            : null,
      };
    } finally {
      release();
      if (directory) await rm(directory, { recursive: true, force: true });
    }
  }
}
