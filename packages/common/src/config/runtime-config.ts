import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseRuntimeToml } from './runtime-toml.js';
import { parseEnv } from 'node:util';
import {
  resolveAppConfig,
  resolveBootstrapConfig,
  type AppConfig,
  type ConfigOverrides,
} from './config.js';

/** 运行时配置加载参数；工作区根目录同时约束 `.env` 和默认数据目录的位置。 */
export interface RuntimeAppConfigInput {
  /** 应用传入注册键以限定环境变量范围，独立调用可省略以按前缀读取。 */
  readonly platformProviderKeys?: readonly string[];
  readonly workspaceRoot: string;
  readonly cli?: ConfigOverrides;
  readonly environment?: Readonly<Record<string, string | undefined>>;
}

/** 读取可选文本文件；文件不存在表示该层未配置，其他错误必须阻止启动。 */
async function readOptionalText(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
}

/** 1、仅工作区引导参数和凭据参与路径选择，禁止旧地址被忽略后把密钥发往默认服务。 */
function startup(
  input: RuntimeAppConfigInput,
  text: string,
): { bootstrap: AppConfig['bootstrap']; environment: NodeJS.ProcessEnv } {
  const file = parseEnv(text);
  const old = Object.keys(file).filter((key) =>
    /^(?:BASE_URL|MODEL|MODEL_(?:COST|CACHE|INPUT|OUTPUT|USD)_.*|LOG_LEVEL|CONSOLE_LOG_LEVEL|LOG_FORMAT|WORKER_POLL_INTERVAL_MS|MAX_CONCURRENT_NETWORK_TASKS|TASK_TYPE_CONCURRENCY|TASK_QUEUE_CONCURRENCY|TASK_THREAD_POOL|OFFICIAL_REQUEST_INTERVAL_MS|PLATFORM_(?:REQUEST_INTERVAL_MS.*|BATCHES_PER_RUN|BROWSER)|MAIL_MODEL_MODE)$/.test(
      key,
    ),
  );
  if (old.length)
    throw new TypeError(
      `请将 .env 中的 ${old.join(', ')} 迁移至数据目录 config.toml，参见 config.example.toml。`,
    );
  const environment = { ...file, ...(input.environment ?? process.env) };
  const bootstrap = resolveBootstrapConfig({
    cwd: resolve(input.workspaceRoot),
    environment,
    ...(input.cli ? { cli: input.cli } : {}),
  });
  return { bootstrap, environment };
}

/** 设置页面和启动入口使用相同的数据目录解析规则，不接受 TOML 内的路径重定向。 */
export function runtimeTomlPath(input: RuntimeAppConfigInput, text: string): string {
  return resolve(startup(input, text).bootstrap.dataRoot.value, 'config.toml');
}

/** 2、按实际数据目录读取 TOML，仅缺失时允许使用默认配置。 */
export async function loadRuntimeAppConfig(input: RuntimeAppConfigInput): Promise<AppConfig> {
  const file = resolve(input.workspaceRoot, '.env');
  // 保存模型设置可同时更换地址和凭据。跨文件读取期间若凭据发生变化，丢弃整组旧快照。
  for (let attempt = 0; attempt < 3; attempt++) {
    const text = (await readOptionalText(file)) ?? '';
    const toml = (await readOptionalText(runtimeTomlPath(input, text))) ?? '';
    if (text === ((await readOptionalText(file)) ?? ''))
      return resolveRuntimeText(input, text, toml);
  }
  throw new Error('启动配置正在更新，请稍后重试。');
}

/** 3、对同一对文件快照执行解析和合并，供启动与 Web 写入前校验复用。 */
export function resolveRuntimeText(
  input: RuntimeAppConfigInput,
  text: string,
  toml: string,
): AppConfig {
  return resolveAppConfig({
    ...startup(input, text),
    runtime: parseRuntimeToml(toml),
    ...(input.platformProviderKeys ? { platformProviderKeys: input.platformProviderKeys } : {}),
    ...(input.cli ? { cli: input.cli } : {}),
  });
}
