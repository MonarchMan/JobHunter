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
import { SqliteAgentRunStore } from '@jobhunter/common/persistence/agent-runs';
import { SqliteUsageRepository } from '@jobhunter/common/persistence/usage-repository';
import { SqliteModelRequestRepository } from '@jobhunter/common/persistence/model-request-repository';
import { ModelPriceSettings } from '@jobhunter/common/config/pricing-settings';
import { backfillModelRequestPricing } from '@jobhunter/common/usage/repricing';
import { UsageService } from '@jobhunter/common/usage';
import { WebJobQueryService } from '@jobhunter/matching/application/web-job-query-service';
import { SqliteJobScoreReader } from '@jobhunter/matching/persistence/job-score-reader';
import { SqliteProfileDerivedDataManager } from '@jobhunter/matching/persistence/profile-derived-data-manager';
import { CalendarQueryService } from '@jobhunter/recruitment/calendar/calendar-query-service';
import { WebCalendarQueryService } from '@jobhunter/recruitment/calendar/web-calendar-query-service';
import {
  firstPartyIndustryPackages,
  resolveIndustryDirectory,
  type IndustrySourcePackage,
} from '@jobhunter/recruitment/catalog-data';
import { platformProviderKeys } from '@jobhunter/recruitment/contracts/platform';
import { ExtensionService } from '@jobhunter/recruitment/extensions';
import { JobQueryService } from '@jobhunter/recruitment/jobs/job-query-service';
import { SqliteExtensionPreferences } from '@jobhunter/recruitment/persistence/extension-preferences';
import {
  SqliteCompanyLookupRepository,
  SqliteJobQueryRepository,
} from '@jobhunter/recruitment/persistence/job-query-repository';
import { SqliteSettingsStore } from '@jobhunter/recruitment/persistence/settings';
import { SqliteRecruitmentMailRepository } from '@jobhunter/recruitment/persistence/sqlite-recruitment-mail-repository';
import {
  assertSourceCatalogAvailable,
  initializeSourceCatalog,
} from '@jobhunter/recruitment/persistence/source-catalog-seed';
import { SqliteWebSourceRepository } from '@jobhunter/recruitment/persistence/web-source-repository';
import { SystemSettingsService } from '@jobhunter/recruitment/settings';
import { SqliteCandidateProfileRepository } from '@jobhunter/user/persistence';
import { CandidateProfileService } from '@jobhunter/user/profile/candidate-profile-service';
import { ProfileInspectionService } from '@jobhunter/user/profile/profile-inspection-service';
import { ProfileManagementService } from '@jobhunter/user/profile/resume-profile-workflow';
import { WebProfileService } from '@jobhunter/user/profile/web-profile-service';
import { browserFixtureIdentity } from './browser-test-isolation.js';
import { DashboardQueryService } from './dashboard/query-service.js';
import { createDashboardReadModel } from './dashboard/runtime.js';
import { getWebSourcePackages } from './plugin-media.js';

/** 直接装配默认负责初始化来源；正式启动器仅在确认同一数据目录时接管。 */
export interface WebRuntimeOptions {
  readonly migrationsFolder?: string;
  readonly sourcePackages?: readonly IndustrySourcePackage[];
  readonly sourcesInitializedByHost?: boolean;
  readonly reloadConfig?: () => Promise<AppConfig>;
}

/** 装配读写共用的数据库和查询服务；初始化失败时不留下打开的连接。 */
export function createWebQueryRuntime(
  config: AppConfig,
  options: WebRuntimeOptions = {},
): WebQueryRuntime {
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
    const packages = options.sourcePackages ?? firstPartyIndustryPackages;
    const { catalog } = resolveIndustryDirectory(packages);
    if (options.sourcesInitializedByHost) assertSourceCatalogAvailable(client, catalog);
    else initializeSourceCatalog(client, catalog);
    const ids = new SystemIdGenerator();
    const clock = { now: () => utcInstant(Date.now()) };
    const preferences = new SqliteExtensionPreferences(client);
    const extensions = new ExtensionService(preferences, packages);
    const settings = new SystemSettingsService({
      repository: new SqliteSettingsStore(client),
      clock,
      analysisModelAvailable: hasConfiguredModel(config.model),
    });
    const webSources = new SqliteWebSourceRepository(
      client,
      () => extensions.sourceVisibility(),
      catalog,
    );
    const jobs = new JobQueryService({
      jobs: new SqliteJobQueryRepository(client, new SqliteJobScoreReader(client)),
      companies: new SqliteCompanyLookupRepository(client),
    });
    const profileRepository = new SqliteCandidateProfileRepository(
      client,
      new SqliteProfileDerivedDataManager(client),
    );
    const candidateProfiles = new CandidateProfileService({
      repository: profileRepository,
      clock,
      ids,
    });
    const inspection = new ProfileInspectionService({
      profiles: profileRepository,
      agentRuns: new SqliteAgentRunStore(client),
    });
    const profiles = new ProfileManagementService({ profiles: candidateProfiles, inspection });
    const webProfiles = new WebProfileService({
      profiles: candidateProfiles,
      inspection,
      management: profiles,
    });
    const recruitmentMailRepository = new SqliteRecruitmentMailRepository(client);
    const services = {
      dashboard: new DashboardQueryService(createDashboardReadModel(client)),
      usage: new UsageService(new SqliteUsageRepository(client), config.model.usdToCnyRate.value),
      calendar: new WebCalendarQueryService(new CalendarQueryService(recruitmentMailRepository)),
      settings,
      extensions,
      webSources,
      webJobs: new WebJobQueryService(jobs, () => extensions.enabledCompanyIds()),
      webProfiles,
    };
    return {
      config,
      options,
      database,
      ids,
      clock,
      preferences,
      recruitmentMailRepository,
      jobs,
      profileRepository,
      candidateProfiles,
      profiles,
      services,
    };
  } catch (error) {
    database.close();
    throw error;
  }
}

/** 从当前宿主配置创建基础装配；不接受来自页面或请求的初始化标记。 */
export async function loadQueryRuntime(): Promise<WebQueryRuntime> {
  const workspaceRoot = process.env.JOBHUNTER_WORKSPACE_ROOT ?? process.cwd();
  const reloadConfig = (): Promise<AppConfig> =>
    loadRuntimeAppConfig({ workspaceRoot, platformProviderKeys });
  const config = await reloadConfig();
  return createWebQueryRuntime(config, {
    reloadConfig,
    migrationsFolder: path.join(workspaceRoot, 'packages', 'common', 'migrations', 'legacy'),
    sourcePackages: await getWebSourcePackages(),
    sourcesInitializedByHost:
      Boolean(process.env.TASK_HOST_TOKEN) &&
      !browserFixtureIdentity(process.env) &&
      process.env.JOBHUNTER_INITIALIZED_SOURCE_ROOT === config.bootstrap.dataRoot.value,
  });
}

/** 查询入口不暴露装配对象上的写方法。 */
export interface WebQueries {
  dashboard: Pick<DashboardQueryService, 'get'>;
  usage: Pick<UsageService, 'today'>;
  calendar: Pick<WebCalendarQueryService, 'list'>;
  settings: Pick<SystemSettingsService, 'get'>;
  extensions: Pick<ExtensionService, 'list' | 'enabledJobSubfamilies'>;
  webSources: Pick<SqliteWebSourceRepository, 'companyNames' | 'jobCounts'>;
  webJobs: Pick<WebJobQueryService, 'list'>;
  webProfiles: Pick<WebProfileService, 'list'>;
}

/** 仅供组合根扩展完整容器：连接和投影均来自同一次受保护的装配。 */
export interface WebQueryRuntime {
  readonly config: AppConfig;
  readonly options: WebRuntimeOptions;
  readonly database: SqliteDatabaseHandle;
  readonly clock: Clock;
  readonly ids: SystemIdGenerator;
  readonly preferences: SqliteExtensionPreferences;
  readonly recruitmentMailRepository: SqliteRecruitmentMailRepository;
  readonly jobs: JobQueryService;
  readonly profileRepository: SqliteCandidateProfileRepository;
  readonly candidateProfiles: CandidateProfileService;
  readonly profiles: ProfileManagementService;
  readonly services: {
    readonly dashboard: DashboardQueryService;
    readonly usage: UsageService;
    readonly calendar: WebCalendarQueryService;
    readonly settings: SystemSettingsService;
    readonly extensions: ExtensionService;
    readonly webSources: SqliteWebSourceRepository;
    readonly webJobs: WebJobQueryService;
    readonly webProfiles: WebProfileService;
  };
}
