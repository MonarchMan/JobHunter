import { assertExamples } from '../../../scripts/test/examples.js';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  loadRuntimeAppConfig,
  hasConfiguredModel,
  resolveAppConfig,
  resolveRuntimeText,
  resolveBootstrapConfig,
  normalizeModelPricingId,
  SecretString,
} from '../src/config/index.js';
import { resolveModelPricing } from '../src/config/model-pricing.js';
import { saveEditableSettings } from '../src/config/editable-settings.js';

describe('工作区启动参数与数据目录 TOML 配置', () => {
  it('独立保存官网间隔，校验边界并保护启动环境覆盖值', async () => {
    const root = await mkdtemp(join(tmpdir(), 'jobhunter-official-'));
    const input = { workspaceRoot: root, environment: {} };
    const group = 'officialCollection';
    try {
      expect(() => resolveRuntimeText(input, 'OFFICIAL_REQUEST_INTERVAL_MS=500', '')).toThrow(
        'config.toml',
      );
      const saved = saveEditableSettings(input, {
        group: 'collection',
        batches: 2,
        intervalMs: 500,
      });
      expect(saved.officialIntervalMs).toBe(0);
      expect(saveEditableSettings(input, { group, intervalMs: 30125 })).toMatchObject({
        officialIntervalMs: 30125,
        intervalMs: 500,
      });
      for (const intervalMs of [-1, 0.5, 60001]) {
        expect(() => saveEditableSettings(input, { group, intervalMs })).toThrow();
      }
      expect(() =>
        saveEditableSettings(
          { ...input, environment: { OFFICIAL_REQUEST_INTERVAL_MS: '60000' } },
          { group, intervalMs: 0 },
        ),
      ).toThrow('启动环境');
      expect((await loadRuntimeAppConfig(input)).officialRequestIntervalMs.value).toBe(30125);
      expect(saveEditableSettings(input, { group, intervalMs: 0 }).officialIntervalMs).toBe(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('模板可直接加载，指定的间隔和价格分别接受标量覆盖', async () => {
    const template = await readFile(
      new URL('../../../config.example.toml', import.meta.url),
      'utf8',
    );
    const input = {
      workspaceRoot: process.cwd(),
      environment: { PLATFORM_REQUEST_INTERVAL_MS_BOSS: '7000' },
    };
    const config = resolveRuntimeText(input, '', template);
    expect(config.worker.threadPool?.value.maxActiveTasks).toBe(8);
    expect(config.platforms.requestIntervalMsByProvider.value.boss).toBe(7000);
    const custom = resolveRuntimeText(
      input,
      '',
      '[model]\ninputCostPerMillion=0.5\nusdToCnyRate=7.1\n[platform.requestIntervalMsByProvider]\nboss=5000\n"51job"=3000',
    );
    expect(custom.model.inputCostPerMillionUsd.value).toBe(0.5);
    expect(custom.model.usdToCnyRate.value).toBe(7.1);
    expect(custom.platforms.requestIntervalMsByProvider.value).toEqual({
      boss: 7000,
      '51job': 3000,
    });
    expect(() =>
      resolveRuntimeText(input, 'BASE_URL=https://old.example.test\nAPI_KEY=secret', ''),
    ).toThrow('config.toml');
  });

  it('reloads edited settings without moving an existing credential to a new model service', async () => {
    const root = await mkdtemp(join(tmpdir(), 'jobhunter-settings-'));
    const input = { workspaceRoot: root, environment: {} };
    try {
      await writeFile(join(root, '.env'), 'API_KEY=old-secret\nDATA_ROOT=./custom\n');
      await mkdir(join(root, 'custom'));
      const file = join(root, 'custom', 'config.toml');
      await writeFile(
        file,
        '[platform.requestIntervalMsByProvider]\nliepin = 1750 # keep\n[worker]\nmaxConcurrentNetworkTasks = 4 # retained\n',
      );
      const change = {
        group: 'model',
        baseUrl: 'https://models.example.test/v1',
        model: 'example',
      };
      expect(() => saveEditableSettings(input, change)).toThrow('重新配置密钥');
      const saved = saveEditableSettings(input, { ...change, apiKey: 'new-#secret' });
      expect(JSON.stringify(saved)).not.toContain('secret');
      saveEditableSettings(input, { group: 'collection', batches: 2, intervalMs: 500 });
      expect(() =>
        saveEditableSettings(
          { ...input, environment: { API_KEY: 'external-secret' } },
          { ...change, baseUrl: 'http://localhost:9000', apiKey: 'new-key' },
        ),
      ).toThrow();
      saveEditableSettings(input, { group: 'worker', concurrency: 10 });
      saveEditableSettings(input, { group: 'browser', browser: 'edge' });
      const contents = await readFile(file, 'utf8');
      expect(contents).not.toContain('secret');
      expect(contents).toContain('maxConcurrentNetworkTasks = 10 # retained');
      expect(contents).toContain('liepin = 1750 # keep');
      expect(await readFile(join(root, '.env'), 'utf8')).not.toContain(change.baseUrl);
      const config = await loadRuntimeAppConfig(input);
      expect(config.worker.maxConcurrentNetworkTasks.value).toBe(10);
      expect(config.platforms.browser?.value).toBe('edge');
      expect(config.model.apiKey.value?.reveal()).toBe('new-#secret');
      expect(config.model.baseUrl.value).toBe(change.baseUrl);
      expect(config.platforms.batchesPerRun.value).toBe(2);
      expect(config.platforms.requestIntervalMsByProvider.value.liepin).toBe(1750);
      saveEditableSettings(input, {
        group: 'providerIntervals',
        intervals: { liepin: null, boss: 1000, '51job': 1500 },
      });
      const intervals = (await loadRuntimeAppConfig(input)).platforms.requestIntervalMsByProvider
        .value;
      expect(intervals).toEqual({ boss: 1000, '51job': 1500 });
      expect(await readFile(file, 'utf8')).not.toContain('liepin = 1750');
      saveEditableSettings(input, { group: 'providerIntervals', intervals: { '51job': null } });
      expect(
        (await loadRuntimeAppConfig(input)).platforms.requestIntervalMsByProvider.value,
      ).toEqual({ boss: 1000 });
      expect(() =>
        saveEditableSettings(
          { ...input, environment: { PLATFORM_REQUEST_INTERVAL_MS_BOSS: '2000' } },
          { group: 'providerIntervals', intervals: { boss: null } },
        ),
      ).toThrow('启动环境');
      saveEditableSettings(input, { group: 'mail', modelMode: 'configured' });
      expect((await loadRuntimeAppConfig(input)).mail.classification.modelMode.value).toBe(
        'configured',
      );
      saveEditableSettings(input, { ...change, model: '' });
      expect(() => saveEditableSettings(input, { group: 'mail', modelMode: 'configured' })).toThrow(
        '有效的模型',
      );
      saveEditableSettings(input, { ...change, model: '' });
      expect((await loadRuntimeAppConfig(input)).model.modelName.value).toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('normalizes model IDs and applies explicit pricing overrides', () => {
    expect(normalizeModelPricingId('OpenAI/gpt-5.4:free')).toBe('gpt-5.4');
    const bootstrap = resolveBootstrapConfig({ environment: {} });
    const config = resolveAppConfig({
      bootstrap,
      environment: {
        MODEL: 'OpenAI/gpt-5.4',
        BASE_URL: 'https://models.example.test/v1',
        API_KEY: 'secret-value',
      },
    });
    expect(config.model.inputCostPerMillionUsd.value).toBeNull();
    expect(config.model.outputCostPerMillionUsd.value).toBeNull();
    const overridden = resolveAppConfig({
      bootstrap,
      environment: {
        MODEL: 'OpenAI/gpt-5.4',
        BASE_URL: 'https://models.example.test/v1',
        API_KEY: 'secret-value',
        MODEL_INPUT_COST_PER_MILLION_USD: '9',
      },
    });
    expect(overridden.model.inputCostPerMillionUsd.value).toBe(9);
    expect(overridden.model.outputCostPerMillionUsd.value).toBeNull();
    expect(
      resolveModelPricing({
        model: 'OpenAI/gpt-5.4',
        baseUrl: overridden.model.baseUrl.value,
        currency: overridden.model.costCurrency.value,
        requestedAt: 0,
        inputTokens: 100,
        outputTokens: 10,
        inputPrice: overridden.model.inputCostPerMillionUsd.value,
      }).prices,
    ).toEqual([9, 15, 0.25, 0, 0]);
  });

  assertExamples([
    ['OpenAI/gpt-4o-mini', 0.15, 0.6, 0.075],
    ['anthropic/claude-3-5-sonnet-20241022', 3, 15, 0.3],
    ['deepseek/deepseek-chat', 0.44, 1.32, 0.014],
    ['deepseek-v4.1-flash-1017', 0.3, 1.2, 0.006],
    ['DeepSeek/DeepSeek-V4.1-Flash-1214', 0.3, 1.2, 0.006],
    ['ZHIPU/GLM-5.3-Flash', 0.15, 0.5, 0.03],
    ['ZHIPU/GLM-5.3-FlashX', 0.37, 1.25, 0.075],
  ] as const)(
    'uses the built-in reference quote for %s',
    (model, inputPrice, outputPrice, cacheRead) => {
      const quote = resolveModelPricing({
        model,
        baseUrl: 'https://models.example.test/v1',
        currency: 'USD',
        requestedAt: 0,
        inputTokens: 100,
        outputTokens: 10,
      });
      expect(quote.prices.slice(0, 3)).toEqual([inputPrice, outputPrice, cacheRead]);
    },
  );

  assertExamples([
    ['deepseek-v4.1-flash-1017', '2026-11-13T01:00:00Z', 'peak', [2, 8, 0.04, 0, 0]],
    ['deepseek-v4.1-flash-1214', '2026-12-15T01:00:00Z', 'peak', [2, 8, 0.04, 0, 0]],
    ['deepseek-v4.1-flash-1214', '2026-12-15T04:00:00Z', 'off-peak', [1, 4, 0.02, 0, 0]],
  ] as const)('prices %s at %s on the official API', (model, time, period, prices) => {
    expect(
      resolveModelPricing({
        model,
        baseUrl: 'https://api.deepseek.com',
        currency: 'CNY',
        requestedAt: Date.parse(time),
        inputTokens: 100,
        outputTokens: 10,
      }),
    ).toMatchObject({ period, prices });
  });

  it('requires explicit mail model consent', () => {
    const bootstrap = resolveBootstrapConfig({ environment: {} });
    expect(resolveAppConfig({ bootstrap, environment: {} }).mail.classification.modelMode).toEqual({
      value: 'off',
      source: 'default',
    });
    expect(
      resolveAppConfig({ bootstrap, environment: { MAIL_MODEL_MODE: 'configured' } }).mail
        .classification.modelMode,
    ).toEqual({ value: 'configured', source: 'environment' });
    expect(() =>
      resolveAppConfig({ bootstrap, environment: { MAIL_MODEL_MODE: 'invalid' } }),
    ).toThrow();
  });

  it('applies CLI, environment, then default precedence', () => {
    const bootstrap = resolveBootstrapConfig({ cwd: 'C:/workspace', environment: {} });
    const config = resolveAppConfig({
      bootstrap,
      cli: { logLevel: 'debug' },
      environment: {
        LOG_LEVEL: 'warn',
        WORKER_POLL_INTERVAL_MS: '2500',
        MAX_CONCURRENT_NETWORK_TASKS: '7',
        BASE_URL: 'https://models.example.test/v1',
        MODEL: 'test-model',
        API_KEY: 'secret-value',
      },
    });
    expect(config.logLevel).toEqual({ value: 'debug', source: 'cli' });
    expect(config.worker.pollIntervalMs).toEqual({ value: 2500, source: 'environment' });
    expect(config.worker.maxConcurrentNetworkTasks).toEqual({ value: 7, source: 'environment' });

    expect(config.model.provider).toEqual({ value: 'openai-compatible', source: 'environment' });
    expect(config.model.apiKey.value?.reveal()).toBe('secret-value');
  });

  it('maps provider-specific platform intervals from environment variables', () => {
    const bootstrap = resolveBootstrapConfig({ environment: {} });
    expect(
      resolveAppConfig({ bootstrap, environment: {} }).platforms.requestIntervalMsByProvider,
    ).toEqual({ value: {}, source: 'default' });
    expect(
      resolveAppConfig({
        bootstrap,
        environment: {
          PLATFORM_REQUEST_INTERVAL_MS_BOSS: '0',
          PLATFORM_REQUEST_INTERVAL_MS_LIEPIN: '1000',
        },
      }).platforms.requestIntervalMsByProvider,
    ).toEqual({ value: { boss: 0, liepin: 1000 }, source: 'environment' });
  });

  it('按装配的平台键读取间隔覆盖值，忽略未注册的环境变量', () => {
    const config = resolveAppConfig({
      bootstrap: resolveBootstrapConfig({ environment: {} }),
      platformProviderKeys: ['example', '51job'],
      environment: {
        PLATFORM_REQUEST_INTERVAL_MS_EXAMPLE: '0',
        PLATFORM_REQUEST_INTERVAL_MS_51JOB: '250',
        PLATFORM_REQUEST_INTERVAL_MS_UNKNOWN: 'invalid',
      },
    });
    expect(config.platforms.requestIntervalMsByProvider).toEqual({
      value: { example: 0, '51job': 250 },
      source: 'environment',
    });
  });

  it('读取单轮批数并拒绝超出支持范围的配置', () => {
    const bootstrap = resolveBootstrapConfig({ environment: {} });
    expect(resolveAppConfig({ bootstrap, environment: {} }).platforms.batchesPerRun.value).toBe(10);
    expect(
      resolveAppConfig({ bootstrap, environment: { PLATFORM_BATCHES_PER_RUN: '3' } }).platforms
        .batchesPerRun.value,
    ).toBe(3);
    for (const value of ['0', '21', '1.5'])
      expect(() =>
        resolveAppConfig({ bootstrap, environment: { PLATFORM_BATCHES_PER_RUN: value } }),
      ).toThrow();
  });

  assertExamples(['-1', '1.5', '60001', 'invalid'])(
    'rejects invalid platform interval %s',
    (value) => {
      const bootstrap = resolveBootstrapConfig({ environment: {} });
      expect(() =>
        resolveAppConfig({
          bootstrap,
          environment: { PLATFORM_REQUEST_INTERVAL_MS_LIEPIN: value },
        }),
      ).toThrow();
    },
  );

  it('resolves bootstrap paths without a JSON runtime config', () => {
    const bootstrap = resolveBootstrapConfig({
      cwd: 'C:/workspace',
      cli: { dataRoot: './cli-data' },
      environment: { JOBHUNTER_CONFIG_PATH: './ignored-config.json' },
    });
    expect(bootstrap).toEqual({
      dataRoot: { value: resolve('C:/workspace', 'cli-data'), source: 'cli' },
      mailboxConfigPath: {
        value: resolve('C:/workspace', 'cli-data', 'mail', 'mailboxes.json'),
        source: 'default',
      },
      mailboxCredentialPath: {
        value: resolve('C:/workspace', 'cli-data', 'mail', 'credentials.enc.json'),
        source: 'default',
      },
      mailboxCredentialKeyPath: {
        value: resolve('C:/workspace', 'cli-data', 'mail', 'credentials.key'),
        source: 'default',
      },
    });
  });

  it('keeps mailbox storage paths configurable through environment', () => {
    const bootstrap = resolveBootstrapConfig({
      cwd: 'C:/workspace',
      environment: { MAILBOX_CONFIG_PATH: './private/mailboxes.json' },
    });
    expect(bootstrap.mailboxConfigPath).toEqual({
      value: resolve('C:/workspace', 'private/mailboxes.json'),
      source: 'environment',
    });
  });

  it('loads TOML relative to DATA_ROOT and lets process values override it', async () => {
    const workspaceRoot = await mkdtemp(join(tmpdir(), 'jobhunter-runtime-config-'));
    try {
      // 1、写入工作区 `.env`，并创建旧 JSON 文件验证它不会被读取。
      await writeFile(
        join(workspaceRoot, '.env'),
        ['DATA_ROOT=./runtime-data', 'API_KEY=workspace-secret'].join('\n'),
        'utf8',
      );
      await mkdir(join(workspaceRoot, 'runtime-data'));
      await writeFile(
        join(workspaceRoot, 'runtime-data', 'config.json'),
        '{"logLevel":"debug"}',
        'utf8',
      );
      await writeFile(
        join(workspaceRoot, 'runtime-data', 'config.toml'),
        '[logging]\nlevel="error"\n[worker]\npollIntervalMs=2000\n[model]\nmodel="workspace-model"\nbaseUrl="https://workspace-model.example.test/v1"',
      );
      // 2、进程环境只覆盖模型名，其他字段继续读取 TOML。
      const config = await loadRuntimeAppConfig({
        workspaceRoot,
        environment: { MODEL: 'process-model' },
      });
      // 3、旧 JSON 不参与解析，密钥仍保持脱敏包装。
      expect(config.bootstrap.dataRoot.value).toBe(join(workspaceRoot, 'runtime-data'));
      expect(config.logLevel).toEqual({ value: 'error', source: 'toml' });
      expect(config.worker.pollIntervalMs).toEqual({ value: 2000, source: 'toml' });
      expect(config.model.modelName).toEqual({ value: 'process-model', source: 'environment' });
      expect(config.model.apiKey.value?.reveal()).toBe('workspace-secret');
      expect(JSON.stringify(config.model.apiKey)).not.toContain('workspace-secret');
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it('configures encrypted mailbox credential files and redacts the optional master key', () => {
    const bootstrap = resolveBootstrapConfig({
      cwd: 'C:/workspace',
      environment: {
        MAILBOX_CREDENTIAL_PATH: './private/credentials.enc.json',
        MAILBOX_CREDENTIAL_KEY_PATH: './private/credentials.key',
      },
    });
    const config = resolveAppConfig({
      bootstrap,
      environment: { MAILBOX_CREDENTIAL_KEY: 'credential-master-key' },
    });
    expect(config.mail.credentialMasterKey.value?.reveal()).toBe('credential-master-key');
    expect(JSON.stringify(config.mail.credentialMasterKey)).not.toContain('credential-master-key');
  });

  it('Web 首次保存只创建选定目录的配置，命令行目录优先', async () => {
    const workspaceRoot = await mkdtemp(join(tmpdir(), 'jobhunter-toml-'));
    try {
      const input = {
        workspaceRoot,
        environment: { DATA_ROOT: 'ignored' },
        cli: { dataRoot: 'chosen' },
      };
      saveEditableSettings(input, { group: 'worker', concurrency: 9 });
      expect((await loadRuntimeAppConfig(input)).worker.maxConcurrentNetworkTasks.value).toBe(9);
      expect(
        (await loadRuntimeAppConfig({ workspaceRoot, environment: {} })).worker
          .maxConcurrentNetworkTasks.value,
      ).toBe(4);
      await expect(readFile(join(workspaceRoot, '.env'))).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(join(workspaceRoot, 'ignored', 'config.toml'))).rejects.toMatchObject({
        code: 'ENOENT',
      });
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it('uses bounded I/O task concurrency defaults', () => {
    const bootstrap = resolveBootstrapConfig({ cwd: 'C:/workspace', environment: {} });
    const config = resolveAppConfig({ bootstrap, environment: {} });
    expect(config.worker.taskTypeConcurrency).toEqual({
      source: 'default',
      value: {
        'source.sync': 3,
        'source.job-detail': 4,
        'source.health-check': 2,
      },
    });
  });

  it('uses the unified model variables without exposing the secret', () => {
    const bootstrap = resolveBootstrapConfig({ cwd: 'C:/workspace', environment: {} });
    const config = resolveAppConfig({
      bootstrap,
      environment: {
        BASE_URL: 'https://models.example.test/v1',
        MODEL: 'test-model',
        API_KEY: 'local-secret',
      },
    });
    expect(config.model.provider.value).toBe('openai-compatible');
    expect(config.model.baseUrl.value).toBe('https://models.example.test/v1');
    expect(config.model.modelName.value).toBe('test-model');
    expect(JSON.stringify(config.model.apiKey)).not.toContain('local-secret');
  });

  it('loads OAuth clients only from the environment and redacts their secrets', () => {
    const bootstrap = resolveBootstrapConfig({ cwd: 'C:/workspace', environment: {} });
    const config = resolveAppConfig({
      bootstrap,
      environment: {
        WEB_BASE_URL: 'http://127.0.0.1:4321/',
        GMAIL_CLIENT_ID: 'gmail-client',
        GMAIL_CLIENT_SECRET: 'gmail-secret',
        MICROSOFT_CLIENT_ID: 'microsoft-client',
        MICROSOFT_CLIENT_SECRET: 'microsoft-secret',
        MICROSOFT_TENANT: 'organizations',
      },
    });

    expect(config.mail.webBaseUrl.value).toBe('http://127.0.0.1:4321');
    expect(config.mail.gmail.clientId.value).toBe('gmail-client');
    expect(config.mail.gmail.clientSecret.value?.reveal()).toBe('gmail-secret');
    expect(config.mail.microsoftGraph.clientId.value).toBe('microsoft-client');
    expect(config.mail.microsoftGraph.clientSecret.value?.reveal()).toBe('microsoft-secret');
    expect(config.mail.microsoftGraph.tenant.value).toBe('organizations');
    expect(JSON.stringify(config.mail)).not.toContain('gmail-secret');
    expect(JSON.stringify(config.mail)).not.toContain('microsoft-secret');
  });

  assertExamples(['https://api.anthropic.com', 'https://gateway.example.test/anthropic'])(
    'infers Anthropic from base URL %s',
    (baseUrl) => {
      const bootstrap = resolveBootstrapConfig({ cwd: 'C:/workspace', environment: {} });
      const config = resolveAppConfig({
        bootstrap,
        environment: {
          BASE_URL: baseUrl,
          API_KEY: 'anthropic-secret',
          MODEL: 'claude-test',
        },
      });
      expect(config.model.provider.value).toBe('anthropic');
      expect(config.model.baseUrl.value).toBe(baseUrl);
      expect(config.model.modelName.value).toBe('claude-test');
      expect(config.model.apiKey.value?.reveal()).toBe('anthropic-secret');
    },
  );

  it('defaults the base URL and provider to OpenAI while leaving credentials optional', () => {
    const bootstrap = resolveBootstrapConfig({ cwd: 'C:/workspace', environment: {} });
    const config = resolveAppConfig({ bootstrap, environment: {} });
    expect(config.model.provider).toEqual({ value: 'openai-compatible', source: 'default' });
    expect(config.model.baseUrl).toEqual({
      value: 'https://api.openai.com/v1',
      source: 'default',
    });
    expect(config.model.modelName.value).toBeNull();
    expect(config.model.apiKey.value).toBeNull();
    expect(hasConfiguredModel(config.model)).toBe(false);
  });

  assertExamples(['invalid endpoint', 'ftp://example.test/model'])(
    'keeps malformed model endpoint unavailable for settings repair: %s',
    (baseUrl) => {
      const bootstrap = resolveBootstrapConfig({ cwd: '/tmp', environment: {} });
      const { model } = resolveAppConfig({
        bootstrap,
        environment: { BASE_URL: baseUrl, MODEL: 'fixture-model', API_KEY: 'fixture-key' },
      });
      expect(hasConfiguredModel(model)).toBe(false);
    },
  );

  it('redacts secrets during implicit string and JSON conversion', () => {
    const secret = new SecretString('sensitive');
    expect(String(secret)).toBe('[REDACTED]');
    expect(JSON.stringify({ secret })).toBe('{"secret":"[REDACTED]"}');
  });
});

it('resolves independent console logging defaults and validates presentation settings', () => {
  const bootstrap = resolveBootstrapConfig({ cwd: '/tmp', environment: {} });
  const defaults = resolveAppConfig({ bootstrap, environment: {} });
  expect(defaults.logLevel.value).toBe('info');
  expect(defaults.consoleLogLevel?.value).toBe('warn');
  expect(defaults.logFormat?.value).toBe('auto');
  const configured = resolveAppConfig({
    bootstrap,
    environment: { LOG_LEVEL: 'debug', CONSOLE_LOG_LEVEL: 'error', LOG_FORMAT: 'pretty' },
  });
  expect(configured.logLevel.value).toBe('debug');
  expect(configured.consoleLogLevel?.value).toBe('error');
  expect(() => resolveAppConfig({ bootstrap, environment: { LOG_FORMAT: 'invalid' } })).toThrow();
});
