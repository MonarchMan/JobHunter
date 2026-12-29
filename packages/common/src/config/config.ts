import type { RuntimeParameters } from './runtime-toml.js';
import {
  threadPoolOptionsSchema,
  type ThreadPoolOptions,
} from '../tasks/execution/thread-pool-options.js';
import { preferredModelCurrency } from './model-pricing.js';
export { normalizeModelPricingId } from './pricing-catalog.js';
import { resolve } from 'node:path';
import { z } from 'zod';

/** 应用层使用的类型约束。 */
export type ConfigSource = 'cli' | 'environment' | 'toml' | 'default';

/** 应用层数据结构或端口契约。 */
export interface SourcedValue<T> {
  readonly value: T;
  readonly source: ConfigSource;
}

/** 根据模型 Base URL 推断出的传输协议类型。 */
export type ModelProvider = 'openai-compatible' | 'anthropic';

// Web 页面和接口可能各自加载配置模块，无法依赖同一个类构造器。
const secretStringBrand = Symbol.for('jobhunter.config.SecretString');

/** 防止密钥在日志、JSON 和字符串插值中意外泄露。 */
export class SecretString {
  readonly #value: string;

  /** 标记放在原型上，对象展开和序列化不会复制密钥身份。 */
  public get [secretStringBrand](): boolean {
    return #value in this;
  }

  /** 仅用于识别已解析配置中的密钥包装对象，兼容不同构建分块。 */
  public static is(value: unknown): value is SecretString {
    return (
      typeof value === 'object' &&
      value !== null &&
      secretStringBrand in value &&
      value[secretStringBrand] === true
    );
  }

  public constructor(value: string) {
    if (value.trim().length === 0) throw new TypeError('Secret value must not be empty.');
    this.#value = value;
  }

  /** 在确需调用外部客户端时显式取出密钥。 */
  public reveal(): string {
    return this.#value;
  }

  public toString(): string {
    return '[REDACTED]';
  }

  /** 执行应用组件对外暴露的操作。 */
  public toJSON(): string {
    return '[REDACTED]';
  }
}

/** 应用层数据结构或端口契约。 */
export interface BootstrapConfig {
  readonly dataRoot: SourcedValue<string>;
  readonly mailboxConfigPath: SourcedValue<string>;
  readonly mailboxCredentialPath: SourcedValue<string>;
  readonly mailboxCredentialKeyPath: SourcedValue<string>;
}

/** 应用层数据结构或端口契约。 */
export interface AppConfig {
  readonly bootstrap: BootstrapConfig;
  readonly logLevel: SourcedValue<'debug' | 'info' | 'warn' | 'error'>;
  readonly consoleLogLevel?: SourcedValue<'debug' | 'info' | 'warn' | 'error'>;
  readonly logFormat?: SourcedValue<'auto' | 'pretty' | 'json'>;
  readonly officialRequestIntervalMs: SourcedValue<number>;
  readonly platforms: {
    readonly browser?: SourcedValue<'auto' | 'chrome' | 'edge'>;
    readonly batchesPerRun: SourcedValue<number>;
    readonly requestIntervalMs: SourcedValue<number>;
    readonly requestIntervalMsByProvider: SourcedValue<
      Readonly<Record<string, number | undefined>>
    >;
  };
  readonly worker: {
    readonly threadPool?: SourcedValue<ThreadPoolOptions>;
    readonly pollIntervalMs: SourcedValue<number>;
    readonly maxConcurrentNetworkTasks: SourcedValue<number>;
    readonly taskTypeConcurrency: SourcedValue<Readonly<Record<string, number>>>;
    readonly taskQueueConcurrency: SourcedValue<Readonly<Record<string, number>>>;
  };
  readonly model: {
    readonly usdToCnyRate: SourcedValue<number>;
    readonly provider: SourcedValue<ModelProvider>;
    readonly baseUrl: SourcedValue<string>;
    readonly modelName: SourcedValue<string | null>;
    readonly apiKey: SourcedValue<SecretString | null>;
    readonly costCurrency: SourcedValue<'USD' | 'CNY'>;
    readonly inputCostPerMillionUsd: SourcedValue<number | null>;
    readonly outputCostPerMillionUsd: SourcedValue<number | null>;
    readonly cacheReadPrice: SourcedValue<number | null>;
    readonly cacheWritePrice: SourcedValue<number | null>;
    readonly cacheWrite1hPrice: SourcedValue<number | null>;
  };
  readonly mail: {
    readonly classification: {
      readonly modelMode: SourcedValue<'off' | 'configured'>;
    };
    readonly webBaseUrl: SourcedValue<string>;
    readonly credentialMasterKey: SourcedValue<SecretString | null>;
    readonly gmail: {
      readonly clientId: SourcedValue<string | null>;
      readonly clientSecret: SourcedValue<SecretString | null>;
    };
    readonly microsoftGraph: {
      readonly clientId: SourcedValue<string | null>;
      readonly clientSecret: SourcedValue<SecretString | null>;
      readonly tenant: SourcedValue<string>;
    };
  };
}

/** 应用层数据结构或端口契约。 */
export interface ConfigOverrides {
  readonly dataRoot?: string;
  readonly logLevel?: string;
  readonly consoleLogLevel?: string;
  readonly logFormat?: string;
  readonly platformRequestIntervalMs?: number;
  readonly workerPollIntervalMs?: number;
  readonly maxConcurrentNetworkTasks?: number;
  readonly taskTypeConcurrency?: Readonly<Record<string, number>>;
  readonly taskQueueConcurrency?: Readonly<Record<string, number>>;
  readonly modelBaseUrl?: string;
  readonly modelName?: string;
  readonly modelApiKey?: string;
}

const defaultOpenAiBaseUrl = 'https://api.openai.com/v1';

const defaultTaskTypeConcurrency: Readonly<Record<string, number>> = {
  'source.sync': 3,
  'source.job-detail': 4,
  'source.health-check': 2,
};

/** 将空字符串配置归一化为未设置。 */
function nonEmpty(value: string | undefined): string | undefined {
  const normalized = value?.trim();
  if (!normalized) return undefined;
  return normalized;
}

/** 命令行与进程环境可临时覆盖本地文件，未配置的项沿用内置值。 */
function choose<T>(
  cli: T | undefined,
  environment: T | undefined,
  fallback: T,
  file?: T,
): SourcedValue<T> {
  if (cli !== undefined) return { value: cli, source: 'cli' };
  if (environment !== undefined) return { value: environment, source: 'environment' };
  if (file !== undefined) return { value: file, source: 'toml' };
  return { value: fallback, source: 'default' };
}

/** 解析并校验环境变量中的非负整数。 */
function environmentInteger(value: string | undefined, name: string): number | undefined {
  const text = nonEmpty(value);
  if (text === undefined) return undefined;
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed)) throw new TypeError(`${name} must be an integer.`);
  return parsed;
}

/** 解析每百万 Token 的美元价格；未配置表示当前模型尚无可用报价。 */
function environmentNonNegativeNumber(value: string | undefined, name: string): number | undefined {
  const text = nonEmpty(value);
  if (text === undefined) return undefined;
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || parsed < 0)
    throw new TypeError(`${name} must be a non-negative number.`);
  return parsed;
}

/** 解析支持的成本货币；价格单位必须与该货币一致，避免混算。 */
function environmentCostCurrency(value: string | undefined): 'USD' | 'CNY' | undefined {
  const currency = nonEmpty(value)?.toUpperCase();
  if (currency === undefined) return undefined;
  if (currency !== 'USD' && currency !== 'CNY')
    throw new TypeError('MODEL_COST_CURRENCY must be USD or CNY.');
  return currency;
}

/** 检查已解析模型配置是否可构造客户端，不发送网络请求。 */
export function hasConfiguredModel(model: AppConfig['model']): boolean {
  const protocol = URL.parse(model.baseUrl.value)?.protocol;
  return Boolean(
    model.modelName.value && model.apiKey.value && (protocol === 'http:' || protocol === 'https:'),
  );
}

/** 根据服务地址选择模型协议；地址无效时仍允许进入设置修正。 */
export function inferModelProvider(baseUrl: string): ModelProvider {
  const parsed = URL.parse(baseUrl);
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) return 'openai-compatible';

  // 1. 官方域名和带 anthropic 独立主机标签的网关使用 Anthropic Messages 协议。
  const hostLabels = parsed.hostname.toLowerCase().split('.');
  if (hostLabels.includes('anthropic')) return 'anthropic';

  // 2. 通用代理可通过独立 `/anthropic/` 路径段声明协议，其余地址统一视为 OpenAI 兼容接口。
  const pathSegments = parsed.pathname
    .toLowerCase()
    .split('/')
    .filter((segment) => segment.length > 0);
  return pathSegments.includes('anthropic') ? 'anthropic' : 'openai-compatible';
}

/** 校验 Web 对外基址，OAuth 回调只能使用 HTTP(S) 且不包含查询参数或片段。 */
function normalizeWebBaseUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new TypeError('web base URL must use HTTP or HTTPS.');
  }
  if (url.search || url.hash) throw new TypeError('web base URL must not contain query or hash.');
  return url.toString().replace(/\/$/, '');
}

/** 解析启动阶段数据目录和邮箱运行数据路径。 */
export function resolveBootstrapConfig(input: {
  readonly cli?: Pick<ConfigOverrides, 'dataRoot'>;
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly cwd?: string;
}): BootstrapConfig {
  const cwd = resolve(/* turbopackIgnore: true */ input.cwd ?? process.cwd());
  const environment = input.environment ?? process.env;
  const dataRootChoice = choose(
    nonEmpty(input.cli?.dataRoot),
    nonEmpty(environment.DATA_ROOT),
    './var',
  );
  const dataRoot = { ...dataRootChoice, value: resolve(cwd, dataRootChoice.value) };
  const mailboxConfigPathChoice = choose(
    undefined,
    nonEmpty(environment.MAILBOX_CONFIG_PATH),
    resolve(dataRoot.value, 'mail', 'mailboxes.json'),
  );
  const mailboxCredentialPathChoice = choose(
    undefined,
    nonEmpty(environment.MAILBOX_CREDENTIAL_PATH),
    resolve(dataRoot.value, 'mail', 'credentials.enc.json'),
  );
  const mailboxCredentialKeyPathChoice = choose(
    undefined,
    nonEmpty(environment.MAILBOX_CREDENTIAL_KEY_PATH),
    resolve(dataRoot.value, 'mail', 'credentials.key'),
  );
  return {
    dataRoot,
    mailboxConfigPath: {
      ...mailboxConfigPathChoice,
      value: resolve(cwd, mailboxConfigPathChoice.value),
    },
    mailboxCredentialPath: {
      ...mailboxCredentialPathChoice,
      value: resolve(cwd, mailboxCredentialPathChoice.value),
    },
    mailboxCredentialKeyPath: {
      ...mailboxCredentialKeyPathChoice,
      value: resolve(cwd, mailboxCredentialKeyPathChoice.value),
    },
  };
}

/** 合并 CLI、环境、TOML 和默认值，生成最终应用配置。 */
export function resolveAppConfig(input: {
  readonly runtime?: RuntimeParameters;
  readonly platformProviderKeys?: readonly string[];
  // 1、应用命令行和环境配置；2、解析并校验并发和模型参数；3、返回来源标记。
  readonly bootstrap: BootstrapConfig;
  readonly cli?: ConfigOverrides;
  readonly environment?: Readonly<Record<string, string | undefined>>;
}): AppConfig {
  const environment = input.environment ?? process.env;
  const { worker, platform, model, logging, mail } = input.runtime ?? {};
  const logLevel = choose(
    nonEmpty(input.cli?.logLevel),
    nonEmpty(environment.LOG_LEVEL),
    'info',
    logging?.level,
  );
  const consoleLogLevel = choose(
    nonEmpty(input.cli?.consoleLogLevel),
    nonEmpty(environment.CONSOLE_LOG_LEVEL),
    'warn',
    logging?.consoleLevel,
  );
  const logFormat = choose(
    nonEmpty(input.cli?.logFormat),
    nonEmpty(environment.LOG_FORMAT),
    'auto',
    logging?.format,
  );
  const parsedLogLevel = z.enum(['debug', 'info', 'warn', 'error']).parse(logLevel.value);
  const modelApiKey = choose(nonEmpty(input.cli?.modelApiKey), nonEmpty(environment.API_KEY), null);
  const modelBaseUrl = choose(
    nonEmpty(input.cli?.modelBaseUrl),
    nonEmpty(environment.BASE_URL),
    defaultOpenAiBaseUrl,
    model?.baseUrl,
  );
  const modelName = choose(
    nonEmpty(input.cli?.modelName),
    nonEmpty(environment.MODEL),
    null,
    nonEmpty(model?.model),
  );
  const costCurrency = choose<'USD' | 'CNY'>(
    undefined,
    environmentCostCurrency(environment.MODEL_COST_CURRENCY),
    preferredModelCurrency(modelName.value, modelBaseUrl.value),
    model?.costCurrency,
  );
  const cacheReadPrice = choose(
    undefined,
    environmentNonNegativeNumber(environment.MODEL_CACHE_READ_COST_PER_MILLION, 'cache read price'),
    null,
    model?.cacheReadCostPerMillion,
  );
  const cacheWritePrice = choose(
    undefined,
    environmentNonNegativeNumber(
      environment.MODEL_CACHE_WRITE_COST_PER_MILLION,
      'cache write price',
    ),
    null,
    model?.cacheWriteCostPerMillion,
  );
  const cacheWrite1hPrice = choose(
    undefined,
    environmentNonNegativeNumber(
      environment.MODEL_CACHE_WRITE_1H_COST_PER_MILLION,
      'one-hour cache write price',
    ),
    null,
    model?.cacheWrite1hCostPerMillion,
  );
  const inputCostPerMillionUsd = choose(
    undefined,
    environmentNonNegativeNumber(environment.MODEL_INPUT_COST_PER_MILLION_USD, 'input model price'),
    null,
    model?.inputCostPerMillion,
  );
  const outputCostPerMillionUsd = choose(
    undefined,
    environmentNonNegativeNumber(
      environment.MODEL_OUTPUT_COST_PER_MILLION_USD,
      'output model price',
    ),
    null,
    model?.outputCostPerMillion,
  );
  const inferredProvider = inferModelProvider(modelBaseUrl.value);
  const pollIntervalMs = choose(
    input.cli?.workerPollIntervalMs,
    environmentInteger(environment.WORKER_POLL_INTERVAL_MS, 'poll interval'),
    1_000,
    worker?.pollIntervalMs,
  );
  const maxConcurrentNetworkTasks = choose(
    input.cli?.maxConcurrentNetworkTasks,
    environmentInteger(environment.MAX_CONCURRENT_NETWORK_TASKS, 'network concurrency'),
    4,
    worker?.maxConcurrentNetworkTasks,
  );
  const taskTypeConcurrency = choose(
    input.cli?.taskTypeConcurrency
      ? { ...defaultTaskTypeConcurrency, ...worker?.concurrency, ...input.cli.taskTypeConcurrency }
      : undefined,
    undefined,
    defaultTaskTypeConcurrency,
    worker?.concurrency ? { ...defaultTaskTypeConcurrency, ...worker.concurrency } : undefined,
  );
  const taskQueueConcurrency = choose(
    input.cli?.taskQueueConcurrency
      ? { ...worker?.queues, ...input.cli.taskQueueConcurrency }
      : undefined,
    undefined,
    {},
    worker?.queues,
  );
  const officialRequestIntervalMs = choose(
    undefined,
    environmentInteger(environment.OFFICIAL_REQUEST_INTERVAL_MS, 'official request interval'),
    0,
    input.runtime?.official?.requestIntervalMs,
  );
  const requestIntervalMs = choose(
    input.cli?.platformRequestIntervalMs,
    environmentInteger(environment.PLATFORM_REQUEST_INTERVAL_MS, 'platform request interval'),
    0,
    platform?.requestIntervalMs,
  );
  const intervalPrefix = 'PLATFORM_REQUEST_INTERVAL_MS_';
  // 装配提供平台目录时仅应用已注册键；进程环境可逐个平台覆盖文件。
  const configured = platform?.requestIntervalMsByProvider ?? {};
  const providerKeys =
    input.platformProviderKeys ??
    new Set([
      ...Object.keys(configured),
      ...Object.keys(environment)
        .filter((name) => name.startsWith(intervalPrefix) && name.length > intervalPrefix.length)
        .map((name) => name.slice(intervalPrefix.length).toLowerCase()),
    ]);
  const intervals: Record<string, number> = {};
  let providerOverride = false;
  for (const key of providerKeys) {
    const value = environmentInteger(
      environment[intervalPrefix + key.toUpperCase()],
      key + ' platform request interval',
    );
    if (value !== undefined) providerOverride = true;
    const effective = value ?? configured[key];
    if (effective !== undefined)
      intervals[key] = z.number().int().min(0).max(60_000).parse(effective);
  }
  const requestIntervalMsByProvider: AppConfig['platforms']['requestIntervalMsByProvider'] = {
    value: intervals,
    source: providerOverride ? 'environment' : Object.keys(intervals).length ? 'toml' : 'default',
  };
  const mailWebBaseUrl = choose(
    undefined,
    nonEmpty(environment.WEB_BASE_URL),
    'http://127.0.0.1:3210',
  );
  const mailboxCredentialMasterKey = choose(
    undefined,
    nonEmpty(environment.MAILBOX_CREDENTIAL_KEY),
    null,
  );
  const gmailClientId = choose(undefined, nonEmpty(environment.GMAIL_CLIENT_ID), null);
  const gmailClientSecret = choose(undefined, nonEmpty(environment.GMAIL_CLIENT_SECRET), null);
  const microsoftClientId = choose(undefined, nonEmpty(environment.MICROSOFT_CLIENT_ID), null);
  const microsoftClientSecret = choose(
    undefined,
    nonEmpty(environment.MICROSOFT_CLIENT_SECRET),
    null,
  );
  const microsoftTenant = choose(undefined, nonEmpty(environment.MICROSOFT_TENANT), 'common');
  return {
    bootstrap: input.bootstrap,
    logLevel: { ...logLevel, value: parsedLogLevel },
    consoleLogLevel: {
      ...consoleLogLevel,
      value: z.enum(['debug', 'info', 'warn', 'error']).parse(consoleLogLevel.value),
    },
    logFormat: { ...logFormat, value: z.enum(['auto', 'pretty', 'json']).parse(logFormat.value) },
    officialRequestIntervalMs: {
      ...officialRequestIntervalMs,
      value: z.number().int().min(0).max(60_000).parse(officialRequestIntervalMs.value),
    },
    platforms: {
      browser: choose(
        undefined,
        z.enum(['auto', 'chrome', 'edge']).optional().parse(nonEmpty(environment.PLATFORM_BROWSER)),
        'auto',
        platform?.browser,
      ),
      batchesPerRun: choose(
        undefined,
        z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .parse(
            environmentInteger(environment.PLATFORM_BATCHES_PER_RUN, 'platform batches per run'),
          ),
        10,
        platform?.batchesPerRun,
      ),
      requestIntervalMs: {
        ...requestIntervalMs,
        value: z.number().int().min(0).max(60_000).parse(requestIntervalMs.value),
      },
      requestIntervalMsByProvider,
    },
    worker: {
      threadPool: {
        source: worker?.threadPool ? 'toml' : 'default',
        value: threadPoolOptionsSchema.parse(worker?.threadPool ?? {}),
      },
      pollIntervalMs: {
        ...pollIntervalMs,
        value: z.number().int().min(100).max(60_000).parse(pollIntervalMs.value),
      },
      maxConcurrentNetworkTasks: {
        ...maxConcurrentNetworkTasks,
        value: z.number().int().min(1).max(32).parse(maxConcurrentNetworkTasks.value),
      },
      taskTypeConcurrency,
      taskQueueConcurrency,
    },
    model: {
      usdToCnyRate: choose(
        undefined,
        z
          .number()
          .positive()
          .optional()
          .parse(environmentNonNegativeNumber(environment.MODEL_USD_TO_CNY_RATE, 'USD/CNY rate')),
        7.2,
        model?.usdToCnyRate,
      ),
      provider: { value: inferredProvider, source: modelBaseUrl.source },
      baseUrl: modelBaseUrl,
      modelName,
      apiKey: {
        source: modelApiKey.source,
        value: modelApiKey.value === null ? null : new SecretString(modelApiKey.value),
      },
      costCurrency,
      inputCostPerMillionUsd,
      outputCostPerMillionUsd,
      cacheReadPrice,
      cacheWritePrice,
      cacheWrite1hPrice,
    },
    mail: {
      classification: {
        modelMode: choose(
          undefined,
          nonEmpty(environment.MAIL_MODEL_MODE) === undefined
            ? undefined
            : z.enum(['off', 'configured']).parse(environment.MAIL_MODEL_MODE?.trim()),
          'off',
          mail?.modelMode,
        ),
      },
      webBaseUrl: { ...mailWebBaseUrl, value: normalizeWebBaseUrl(mailWebBaseUrl.value) },
      credentialMasterKey: {
        source: mailboxCredentialMasterKey.source,
        value:
          mailboxCredentialMasterKey.value === null
            ? null
            : new SecretString(mailboxCredentialMasterKey.value),
      },
      gmail: {
        clientId: gmailClientId,
        clientSecret: {
          source: gmailClientSecret.source,
          value:
            gmailClientSecret.value === null ? null : new SecretString(gmailClientSecret.value),
        },
      },
      microsoftGraph: {
        clientId: microsoftClientId,
        clientSecret: {
          source: microsoftClientSecret.source,
          value:
            microsoftClientSecret.value === null
              ? null
              : new SecretString(microsoftClientSecret.value),
        },
        tenant: microsoftTenant,
      },
    },
  };
}
