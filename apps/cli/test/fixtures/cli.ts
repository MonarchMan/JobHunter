import { runLocalCli, type CliIo } from '../../src/index.js';

/** 每次调用独立收集两条输出流，命令成功后仍可检查诊断信息。 */
export function memoryIo(): {
  readonly io: CliIo;
  readonly stdout: string[];
  readonly stderr: string[];
} {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: {
      stdout: { write: (value) => void stdout.push(value) },
      stderr: { write: (value) => void stderr.push(value) },
    },
  };
}

/** 在指定数据目录执行 JSON 命令，隔离进程环境并验证标准输出可完整解析。 */
export async function command(
  dataRoot: string,
  argv: readonly string[],
  paths: { cwd?: string; workspaceRoot?: string } = {},
): Promise<{
  readonly exitCode: number;
  readonly body: Record<string, unknown>;
  readonly stderr: string;
}> {
  const output = memoryIo();
  const exitCode = await runLocalCli({
    argv: ['--json', '--data-root', dataRoot, ...argv],
    io: output.io,
    environment: {},
    ...paths,
  });
  return {
    exitCode,
    body: JSON.parse(output.stdout.join('')) as Record<string, unknown>,
    stderr: output.stderr.join(''),
  };
}
