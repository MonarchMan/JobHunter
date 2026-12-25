import path from 'node:path';
import {
  hasConfiguredModel,
  loadRuntimeAppConfig,
  type AppConfig,
} from '@jobhunter/common/config/index';
import { SystemIdGenerator, utcInstant, type Clock } from '@jobhunter/common/domain';
import {
  openSqliteDatabase,
  type SqliteDatabaseHandle,
} from '@jobhunter/common/persistence/connection';
import { SqliteModelRequestRepository } from '@jobhunter/common/persistence/model-request-repository';
import { ModelPriceSettings } from '@jobhunter/common/config/pricing-settings';
import { backfillModelRequestPricing } from '@jobhunter/common/usage/repricing';
import { SqliteProfileDerivedDataManager } from '@jobhunter/matching/persistence/profile-derived-data-manager';
import type { IndustrySourcePackage } from '@jobhunter/recruitment/catalog-data';
import { platformProviderKeys } from '@jobhunter/recruitment/contracts/platform';
import { SqliteSettingsStore } from '@jobhunter/recruitment/persistence/settings';
import { SystemSettingsService } from '@jobhunter/recruitment/settings';
import { SqliteCandidateProfileRepository } from '@jobhunter/user/persistence';
import { browserFixtureIdentity } from './browser-test-isolation.js';

/** 直接装配默认负责初始化来源；正式启动器仅在确认同一数据目录时接管。 */
export interface WebRuntimeOptions {
  readonly migrationsFolder?: string;
  readonly sourcePackages?: readonly IndustrySourcePackage[];
  readonly sourcesInitializedByHost?: boolean;
  readonly reloadConfig?: () => Promise<AppConfig>;
}

/** 各业务入口共用同一受保护连接，不在连接初始化时加载招聘目录或页面投影。 */
export interface WebDataRuntime {
  readonly config: AppConfig;
  readonly options: WebRuntimeOptions;
  readonly database: SqliteDatabaseHandle;
  readonly clock: Clock;
  readonly ids: SystemIdGenerator;
  readonly profileRepository: SqliteCandidateProfileRepository;
  readonly settings: SystemSettingsService;
}

/** 打开共享连接并装配对话与招聘查询都需要的仓储；未发布的连接由本次调用释放。 */
export function createWebDataRuntime(
  config: AppConfig,
  options: WebRuntimeOptions = {},
): WebDataRuntime {
  const database = openSqliteDatabase({
    dataRoot: config.bootstrap.dataRoot.value,
    // 同一数据目录的任务宿主已完成迁移。独立入口和夹具仍检查全部迁移文件。
    runMigrations: !options.sourcesInitializedByHost,
    ...(options.migrationsFolder ? { migrationsFolder: options.migrationsFolder } : {}),
  });
  try {
    const { client } = database;
    // 内置目录随版本更新后，启动即补齐历史缺价请求；已有价格快照不在扫描范围内。
    backfillModelRequestPricing(
      new SqliteModelRequestRepository(client),
      new ModelPriceSettings(config.bootstrap.dataRoot.value),
    );
    const ids = new SystemIdGenerator();
    const clock = { now: () => utcInstant(Date.now()) };
    const settings = new SystemSettingsService({
      repository: new SqliteSettingsStore(client),
      clock,
      analysisModelAvailable: hasConfiguredModel(config.model),
    });
    const profileRepository = new SqliteCandidateProfileRepository(
      client,
      new SqliteProfileDerivedDataManager(client),
    );
    return { config, options, database, ids, clock, profileRepository, settings };
  } catch (error) {
    database.close();
    throw error;
  }
}

/** 从当前宿主配置创建基础装配；不接受来自页面或请求的初始化标记。 */
export async function loadWebDataRuntime(): Promise<WebDataRuntime> {
  const workspaceRoot = process.env.JOBHUNTER_WORKSPACE_ROOT ?? process.cwd();
  const reloadConfig = (): Promise<AppConfig> =>
    loadRuntimeAppConfig({ workspaceRoot, platformProviderKeys });
  const config = await reloadConfig();
  return createWebDataRuntime(config, {
    reloadConfig,
    migrationsFolder: path.join(workspaceRoot, 'packages', 'common', 'migrations', 'legacy'),
    sourcesInitializedByHost:
      Boolean(process.env.TASK_HOST_TOKEN) &&
      !browserFixtureIdentity(process.env) &&
      process.env.JOBHUNTER_INITIALIZED_SOURCE_ROOT === config.bootstrap.dataRoot.value,
  });
}
