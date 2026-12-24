import { existsSync } from 'node:fs';
import { z } from 'zod';
import {
  inferModelProvider,
  loadRuntimeAppConfig,
  type RuntimeAppConfigInput,
} from '@jobhunter/common/config/index';
import type { PlatformRetentionSummary } from '@jobhunter/recruitment/platform-application/platform-activity';
import type { BackupListView } from '@jobhunter/common/operations/backup-service';
import type { CleanupTaskPolicy } from '@jobhunter/common/operations/cleanup-handler';
import type { CleanupOperationPlan } from '@jobhunter/common/operations/cleanup-service';
import {
  readEditableSettings,
  type EditableSettings,
  type modelSettingsFields,
  SettingsEditError,
} from '@jobhunter/common/config/editable-settings';
import { AnthropicModelClient, OpenAiCompatibleModelClient } from '@jobhunter/common/models';
import { localBackupDirectory } from '@jobhunter/common/operations/backup-handler';
import { BackupService } from '@jobhunter/common/operations/backup-service';
import { SqliteBackupOperations } from '@jobhunter/common/persistence/backup-operations';
import { browserPortFile } from '@jobhunter/recruitment/platform-browser-discovery';
import { browserFixtureIdentity } from './browser-test-isolation.js';
import { getWebContainer } from './container.js';

/** 浏览器验收的可编辑文件位于独立夹具，正式运行读取工作区凭据和数据目录 TOML。 */
export function runtimeSettingsInput(): RuntimeAppConfigInput {
  const workspaceRoot =
    process.env.DATA_ROOT && browserFixtureIdentity(process.env)
      ? process.env.DATA_ROOT
      : (process.env.JOBHUNTER_WORKSPACE_ROOT ?? process.cwd());
  return { workspaceRoot };
}

/** 供界面使用的磁盘设置与维护摘要，最近备份使用 ISO 时间。 */
export interface SettingsOverview {
  runtime: EditableSettings;
  retention: PlatformRetentionSummary;
  dataRoot: string;
  directory: string;
  latest: string | null;
  backups: readonly BackupListView[];
  cleanupPolicy: CleanupTaskPolicy;
}

/** 页面只需要清理汇总与确认凭据，不读取候选文件清单。 */
export type SystemCleanupPreview = Omit<CleanupOperationPlan, 'candidates'>;

/** 页面只接收常用字段、清理摘要和最近的本地备份时间。 */
export async function settingsOverview(): Promise<SettingsOverview> {
  const input = runtimeSettingsInput();
  const container = await getWebContainer();
  const dataRoot = container.dataRoot;
  const directory = localBackupDirectory(dataRoot);
  const backups = new BackupService(new SqliteBackupOperations(dataRoot));
  const list = await backups.list(directory);
  return {
    runtime: readEditableSettings(input),
    retention: container.services.platformActivity.retentionSummary(),
    dataRoot,
    directory,
    latest: list[0]?.createdAt ?? null,
    backups: list,
    cleanupPolicy: container.services.maintenance.cleanupPolicy(),
  };
}

/** 检测文件不建立调试连接，避免为了查看配置弹出授权窗口。 */
export function detectDebugFile(browser: 'auto' | 'edge' | 'chrome'): boolean {
  return existsSync(browserPortFile(browser));
}

const probeOutput = z.object({ ok: z.literal(true) }).strict();

/** 只探测草稿。密钥留空时仅可向同一地址发送已保存的凭据。 */
export async function testModelConnection(
  draft: z.infer<typeof modelSettingsFields>,
  signal: AbortSignal,
): Promise<void> {
  if (!draft.model) throw new SettingsEditError('请输入模型名称。');
  let apiKey = draft.apiKey;
  if (!apiKey) {
    const { model: saved } = await loadRuntimeAppConfig(runtimeSettingsInput());
    if (draft.baseUrl !== saved.baseUrl.value)
      throw new SettingsEditError('测试新服务地址时，请输入该地址的 API 密钥。');
    apiKey = saved.apiKey.value?.reveal();
  }
  if (!apiKey) throw new SettingsEditError('请输入 API 密钥。');
  const Client =
    inferModelProvider(draft.baseUrl) === 'anthropic'
      ? AnthropicModelClient
      : OpenAiCompatibleModelClient;
  const client = new Client({
    baseUrl: draft.baseUrl,
    model: draft.model,
    apiKey,
    timeoutMs: 12_000,
    fetchImplementation: (address, init) => fetch(address, { ...init, redirect: 'error' }),
  });
  try {
    const result = await client.complete(
      {
        systemPrompt: 'Return {"ok":true}.',
        input: 'ping',
        outputSchemaName: 'connection_test',
        outputJsonSchema: {
          type: 'object',
          properties: { ok: { type: 'boolean' } },
          required: ['ok'],
          additionalProperties: false,
        },
        maxOutputTokens: 128,
        tools: [],
      },
      AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    );
    if (result.kind !== 'output' || !probeOutput.safeParse(result.output).success)
      throw new Error('Invalid model probe response.');
  } catch {
    throw new SettingsEditError('模型连接失败，请检查服务地址、模型名称和密钥。');
  }
}
