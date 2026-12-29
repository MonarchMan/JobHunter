import type { AppConfig } from '@jobhunter/common/config/index';
import { SqliteAgentRunStore } from '@jobhunter/common/persistence/agent-runs';
import { SqliteTaskRelationStatusReader } from '@jobhunter/common/persistence/task-relation-status-reader';
import { SqliteUsageRepository } from '@jobhunter/common/persistence/usage-repository';
import { UsageService } from '@jobhunter/common/usage';
import { WebJobDetailService } from '@jobhunter/matching/application/web-job-detail-service';
import { WebJobQueryService } from '@jobhunter/matching/application/web-job-query-service';
import { SqliteJobScoreReader } from '@jobhunter/matching/persistence/job-score-reader';
import { SqliteWebJobTraceRepository } from '@jobhunter/matching/persistence/web-job-trace-repository';
import { ApplicationProgressQueryService } from '@jobhunter/recruitment/applications/application-progress-service';
import { WebApplicationProgressService } from '@jobhunter/recruitment/applications/web-application-progress-service';
import { CalendarQueryService } from '@jobhunter/recruitment/calendar/calendar-query-service';
import { WebCalendarQueryService } from '@jobhunter/recruitment/calendar/web-calendar-query-service';
import {
  firstPartyIndustryPackages,
  resolveIndustryDirectory,
  type IndustrySourcePackage,
} from '@jobhunter/recruitment/catalog-data';
import { ExtensionService } from '@jobhunter/recruitment/extensions';
import { JobQueryService } from '@jobhunter/recruitment/jobs/job-query-service';
import { SqliteExtensionPreferences } from '@jobhunter/recruitment/persistence/extension-preferences';
import { SqliteJobHistoryReader } from '@jobhunter/recruitment/persistence/job-history-reader';
import {
  SqliteCompanyLookupRepository,
  SqliteJobQueryRepository,
} from '@jobhunter/recruitment/persistence/job-query-repository';
import { SqliteRecruitmentMailRepository } from '@jobhunter/recruitment/persistence/sqlite-recruitment-mail-repository';
import {
  assertSourceCatalogAvailable,
  initializeSourceCatalog,
} from '@jobhunter/recruitment/persistence/source-catalog-seed';
import { SqliteWebSourceRepository } from '@jobhunter/recruitment/persistence/web-source-repository';
import type { SystemSettingsService } from '@jobhunter/recruitment/settings';
import { CandidateProfileService } from '@jobhunter/user/profile/candidate-profile-service';
import { ProfileInspectionService } from '@jobhunter/user/profile/profile-inspection-service';
import { ProfileManagementService } from '@jobhunter/user/profile/resume-profile-workflow';
import { WebProfileService } from '@jobhunter/user/profile/web-profile-service';
import { DashboardQueryService } from './dashboard/query-service.js';
import { createDashboardReadModel } from './dashboard/runtime.js';
import { getWebSourcePackages } from './plugin-media.js';
import {
  createWebDataRuntime,
  type WebDataRuntime,
  type WebRuntimeOptions,
} from './web-data-runtime.js';

export type { WebRuntimeOptions } from './web-data-runtime.js';

/** 独立容器拥有新连接，来源校验或投影装配失败时必须关闭。 */
export function createWebQueryRuntime(
  config: AppConfig,
  options: WebRuntimeOptions = {},
): WebQueryRuntime {
  const base = createWebDataRuntime(config, options);
  try {
    return extendQueries(base, options.sourcePackages ?? firstPartyIndustryPackages);
  } catch (error) {
    base.database.close();
    throw error;
  }
}

/** 共享连接已发布给其他入口，查询扩展失败时仍允许它们继续工作。 */
export async function loadQueryRuntime(base: WebDataRuntime): Promise<WebQueryRuntime> {
  return extendQueries(base, base.options.sourcePackages ?? (await getWebSourcePackages()));
}

/** 1、校验或初始化来源身份；2、装配依赖招聘目录的投影与其他页面服务。 */
function extendQueries(
  base: WebDataRuntime,
  packages: readonly IndustrySourcePackage[],
): WebQueryRuntime {
  const { config, options, database, clock, ids, profileRepository, settings } = base;
  const { client } = database;
  const { catalog } = resolveIndustryDirectory(packages);
  if (options.sourcesInitializedByHost) assertSourceCatalogAvailable(client, catalog);
  else initializeSourceCatalog(client, catalog);
  const preferences = new SqliteExtensionPreferences(client);
  const extensions = new ExtensionService(preferences, packages);
  const webSources = new SqliteWebSourceRepository(
    client,
    () => extensions.sourceVisibility(),
    catalog,
  );
  const jobs = new JobQueryService({
    jobs: new SqliteJobQueryRepository(client, new SqliteJobScoreReader(client)),
    companies: new SqliteCompanyLookupRepository(client),
  });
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
    sources: profileRepository,
  });
  const recruitmentMailRepository = new SqliteRecruitmentMailRepository(client);
  const services = {
    dashboard: new DashboardQueryService(createDashboardReadModel(client)),
    usage: new UsageService(new SqliteUsageRepository(client), config.model.usdToCnyRate.value),
    calendar: new WebCalendarQueryService(new CalendarQueryService(recruitmentMailRepository)),
    applications: new WebApplicationProgressService(
      new ApplicationProgressQueryService(recruitmentMailRepository),
    ),
    settings,
    extensions,
    webSources,
    webJobs: new WebJobQueryService(jobs, () => extensions.enabledCompanyIds()),
    // 详情与列表共用只读端口，查询评分任务状态无需初始化任务调度器。
    webJobDetails: new WebJobDetailService({
      jobs,
      trace: new SqliteWebJobTraceRepository(
        client,
        new SqliteJobHistoryReader(client),
        profileRepository,
        new SqliteTaskRelationStatusReader(client),
      ),
    }),
    webProfiles,
  };
  return {
    ...base,
    preferences,
    jobs,
    candidateProfiles,
    profiles,
    services,
  };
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
  webJobDetails: Pick<WebJobDetailService, 'get'>;
  webProfiles: Pick<WebProfileService, 'list' | 'get' | 'resumeSources'>;
  applications: Pick<WebApplicationProgressService, 'list'>;
}

/** 仅供组合根扩展完整容器：连接和投影均来自同一次受保护的装配。 */
export interface WebQueryRuntime extends WebDataRuntime {
  readonly preferences: SqliteExtensionPreferences;
  readonly jobs: JobQueryService;
  readonly candidateProfiles: CandidateProfileService;
  readonly profiles: ProfileManagementService;
  readonly services: {
    readonly dashboard: DashboardQueryService;
    readonly usage: UsageService;
    readonly calendar: WebCalendarQueryService;
    readonly applications: WebApplicationProgressService;
    readonly settings: SystemSettingsService;
    readonly extensions: ExtensionService;
    readonly webSources: SqliteWebSourceRepository;
    readonly webJobs: WebJobQueryService;
    readonly webJobDetails: WebJobDetailService;
    readonly webProfiles: WebProfileService;
  };
}
