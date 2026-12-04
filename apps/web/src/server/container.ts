import { ModelPriceSettings, type ManagedPrice } from '@jobhunter/common/config/pricing-settings';
import {
  platformProviderKeys,
  type PlatformProviderKey,
} from '@jobhunter/recruitment/contracts/platform';
import { SqliteResumePolishSuggestionStore } from '@jobhunter/user/persistence/resume-polish-suggestion-store';
import { NodeResearchDelivery } from '@jobhunter/user/persistence/research-delivery';
import { AiSessionService } from '@jobhunter/user/ai/service';
import { createAiReplyHandler } from '@jobhunter/user/ai/handler';
import { SqliteAiSessionRepository } from '@jobhunter/user/persistence/ai-session-repository';
import { UsageService } from '@jobhunter/common/usage';
import { SqliteUsageRepository } from '@jobhunter/common/persistence/usage-repository';
import { ProfilePlatformSearchProvider } from '@jobhunter/matching/profile-platform-search';
import { SqliteProfileDerivedDataManager } from '@jobhunter/matching/persistence/profile-derived-data-manager';
import { SqliteAgentRunCleanup } from '@jobhunter/common/persistence/agent-run-cleanup';
import { SqliteAgentRunStore } from '@jobhunter/common/persistence/agent-runs';
import { SqliteMatchingJobReader } from '@jobhunter/recruitment/persistence/matching-job-reader';
import { SqliteProfileIdentityReader } from '@jobhunter/user/persistence/profile-identity-reader';
import { SqliteJobHistoryReader } from '@jobhunter/recruitment/persistence/job-history-reader';
import { SqliteTaskRelationStatusReader } from '@jobhunter/common/persistence/task-relation-status-reader';
import { WebPlatformService } from '@jobhunter/recruitment/platform-application/web-platforms';
import { PlatformActivityService } from '@jobhunter/recruitment/platform-application/platform-activity';
import { createPlatformTaskHandler } from '@jobhunter/recruitment/platform-application/platforms';
import { createPlatformRetentionTaskHandler } from '@jobhunter/recruitment/platform-application/platform-retention';
import {
  createResumeProfileTaskHandler,
  createResumePolishTaskHandler,
  createResumeDeletionTaskHandler,
  createResumePdfExportTaskHandler,
  type ProfileManagementService,
  ResumeDeletionService,
  ResumeImportService,
  ResumeProfileWorkflow,
  ResumeTemplateService,
} from '@jobhunter/user/profile';
import type { WebProfileService } from '@jobhunter/user/profile/web-profile-service';
import { WebResumeDeletionService } from '@jobhunter/user/profile/web-resume-deletion-service';
import { ResumePolishService } from '@jobhunter/user/profile/resume-polish-service';
import { CalendarQueryService } from '@jobhunter/recruitment/calendar/calendar-query-service';
import { WebCalendarQueryService } from '@jobhunter/recruitment/calendar/web-calendar-query-service';
import { ApplicationProgressQueryService } from '@jobhunter/recruitment/applications/application-progress-service';
import { WebApplicationProgressService } from '@jobhunter/recruitment/applications/web-application-progress-service';
import { DashboardQueryService } from './dashboard/query-service.js';
import { createDashboardReadModel } from './dashboard/runtime.js';
import type { JobQueryService } from '@jobhunter/recruitment/jobs/job-query-service';
import { WebJobDetailService } from '@jobhunter/matching/application/web-job-detail-service';
import type { WebJobQueryService } from '@jobhunter/matching/application/web-job-query-service';
import {
  createJobAnalysis,
  createMatchRevisionTaskHandler,
  createManualJobScoreTaskHandler,
  createBatchJobScoreTaskHandler,
  MatchWorkflowService,
} from '@jobhunter/matching/application';
import {
  createExperienceResearchTaskHandler,
  ExperienceResearchService,
  InterviewExperienceService,
} from '@jobhunter/user/interview';
import { createSourceHealthTaskHandler } from '@jobhunter/recruitment/sync/source-health-handler';
import { createSourceSyncTaskHandler } from '@jobhunter/recruitment/sync/job-sync-handler';
import { ProfileJobIntakePolicy } from '@jobhunter/matching/profile-job-intake-policy';
import { SourceManagementService } from '@jobhunter/recruitment/source-management-service';
import { SourceScheduleReconciliationService } from '@jobhunter/recruitment/sync/source-schedule-reconciliation-service';
import { WebSourceService } from '@jobhunter/recruitment/sync/web-source-service';
import { WebDiagnosticsService } from '@jobhunter/recruitment/diagnostics/web-diagnostics-service';
import { HandlerRegistry, ScheduleService, TaskService } from '@jobhunter/common/tasks';
import type { SystemSettingsService } from '@jobhunter/recruitment/settings';
import { createCleanupTaskHandler } from '@jobhunter/common/operations/cleanup-handler';
import { createBackupTaskHandler } from '@jobhunter/common/operations/backup-handler';
import {
  createMailboxSyncRegistrationHandler,
  MailboxSettingsService,
} from '@jobhunter/recruitment/mail-application';
import type { AppConfig } from '@jobhunter/common/config/index';
import { SqliteArtifactStore } from '@jobhunter/user/persistence/artifact-store';
import { NodeResumeFileReader } from '@jobhunter/user/persistence/resume-file-reader';
import { SqliteMatchingRepository } from '@jobhunter/matching/persistence';
import { SqliteWebJobTraceRepository } from '@jobhunter/matching/persistence/web-job-trace-repository';
import { SqliteSourceManagementRepository } from '@jobhunter/recruitment/persistence/source-management-repository';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { SqliteWebDiagnosticsRepository } from '@jobhunter/recruitment/persistence/web-diagnostics-repository';
import { SqliteResumeDeletionRepository } from '@jobhunter/user/persistence/resume-deletion-repository';
import { SqliteResumeDocumentRepository } from '@jobhunter/user/persistence/resume-document-repository';
import { SqliteResumeDraftRepository } from '@jobhunter/user/persistence/resume-draft-repository';
import { SqliteInterviewExperienceRepository } from '@jobhunter/user/persistence/interview-experience-repository';
import { SqliteInterviewResearchRepository } from '@jobhunter/user/persistence/interview-research-repository';
import { SqliteInterviewTaskRetryCoordinator } from '@jobhunter/user/persistence/interview-task-retry-coordinator';
import { SqliteInterviewTaskPublisher } from '@jobhunter/user/persistence/interview-task-publisher';
import { SqliteRecruitmentMailRepository } from '@jobhunter/recruitment/persistence/sqlite-recruitment-mail-repository';
import { SqlitePlatformActivityRepository } from '@jobhunter/recruitment/persistence/platform-activity-repository';
import { SqlitePlatformRepository } from '@jobhunter/recruitment/persistence/platform-repository';
import {
  EncryptedFileCredentialVault,
  FileMailboxConfigStore,
  MailRuntimeStateStore,
} from '@jobhunter/recruitment/mail-config';
import { mailConnectorMetadata } from '@jobhunter/recruitment/mail-metadata';
import path from 'node:path';
import { createWebQueryRuntime, type WebRuntimeOptions } from './query-runtime.js';
import { getSharedWebRuntime } from './web-queries.js';
import { browserFixtureIdentity } from './browser-test-isolation.js';
import {
  ensureConfiguredTaskHost,
  requestTaskService,
  taskHostConfiguration,
} from '@jobhunter/common/task-host-runtime';
import { pathToFileURL } from 'node:url';
import type { ExtensionService } from '@jobhunter/recruitment/extensions';

/** 模块数据结构或契约。 */
export interface WebApplicationServices extends Readonly<
  Record<PlatformProviderKey, WebPlatformService>
> {
  readonly extensions: Pick<ExtensionService, 'list' | 'enabledPlatforms'> & {
    set(id: string, enabled: boolean): void;
  };
  readonly platformActivity: PlatformActivityService;
  readonly dashboard: DashboardQueryService;
  readonly jobs: JobQueryService;
  readonly webJobs: WebJobQueryService;
  readonly webJobDetails: WebJobDetailService;
  readonly sources: SourceManagementService;
  readonly tasks: TaskService;
  readonly profiles: ProfileManagementService;
  readonly webProfiles: WebProfileService;
  readonly webSources: WebSourceService;
  readonly diagnostics: WebDiagnosticsService;
  readonly usage: UsageService;
  readonly resumeDeletion: WebResumeDeletionService;
  readonly resumes: ResumeProfileWorkflow;
  readonly resumePolish: ResumePolishService;
  readonly resumeTemplates: ResumeTemplateService;
  readonly matches: MatchWorkflowService;
  readonly settings: SystemSettingsService;
  readonly mailboxes: MailboxSettingsService;
  readonly calendar: WebCalendarQueryService;
  readonly applications: WebApplicationProgressService;
  readonly sourceSchedules: SourceScheduleReconciliationService;
  readonly aiSessions: AiSessionService;
  readonly experiences: InterviewExperienceService;
  readonly research: ExperienceResearchService;
}

/** 模块数据结构或契约。 */
export interface WebApplicationContainer {
  readonly dataRoot: string;
  /** 写操作与当前宿主使用相同的启动配置，磁盘草稿在下次启动生效。 */
  ensureTaskHost(): Promise<void>;
  readonly pricing: {
    list(): ManagedPrice[];
    save(input: unknown): void;
    remove(input: unknown): void;
  };
  readonly services: WebApplicationServices;
  readonly mailOAuth: {
    readonly gmail: {
      readonly clientId: string;
      readonly clientSecret?: string;
      readonly redirectUri: string;
    } | null;
    readonly microsoftGraph: {
      readonly clientId: string;
      readonly clientSecret?: string;
      readonly redirectUri: string;
      readonly tenant: string;
    } | null;
  };
  close(): void;
}

/**
 * Web composition root. Handlers are registered for validation and enqueue/retry only;
 * the Web process never executes background work.
 */
/** 打开本地数据库并装配 Web 查询和面试准备服务。 */
export function createLocalWebContainer(
  config: AppConfig,
  options: WebRuntimeOptions = {},
): WebApplicationContainer {
  const base = createWebQueryRuntime(config, options);
  try {
    return completeWebContainer(base);
  } catch (error) {
    base.database.close();
    throw error;
  }
}

/** 在已有查询实例上注册任务和写用例。连接由调用方持有，装配失败不关闭其他正在进行的查询。 */
export function completeWebContainer(
  base: ReturnType<typeof createWebQueryRuntime>,
): WebApplicationContainer {
  const {
    config,
    options,
    database,
    preferences,
    ids,
    clock,
    jobs,
    profileRepository,
    candidateProfiles,
    profiles,
  } = base;
  const { settings, extensions, webJobs, webProfiles } = base.services;
  const blockedSources = (): ReadonlySet<string> => extensions.blockedSources();
  if (!options.sourcesInitializedByHost) settings.applySourceSyncChannelSelection();
  const mailboxStore = new FileMailboxConfigStore(config.bootstrap.mailboxConfigPath.value);
  const mailboxRuntimeState = new MailRuntimeStateStore(config.bootstrap.dataRoot.value);
  const fixtureIdentity = browserFixtureIdentity(process.env);
  const encryptedCredentialVault = new EncryptedFileCredentialVault({
    filePath: config.bootstrap.mailboxCredentialPath.value,
    keyFilePath: config.bootstrap.mailboxCredentialKeyPath.value,
    ...(config.mail.credentialMasterKey.value
      ? { masterKey: config.mail.credentialMasterKey.value.reveal() }
      : {}),
  });
  const credentialVault =
    fixtureIdentity !== null ? createBrowserFixtureCredentialVault() : encryptedCredentialVault;
  const mailboxes = new MailboxSettingsService({
    configs: mailboxStore,
    credentials: credentialVault,
    runtimeState: mailboxRuntimeState,
    metadata: mailConnectorMetadata,
    createMailboxKey: () => ids.generate().replaceAll('-', '').slice(0, 16).toLowerCase(),
  });
  const registry = new HandlerRegistry();
  registry.register(createBackupTaskHandler());
  registry.register(createAiReplyHandler({}));
  registry.register(
    createPlatformRetentionTaskHandler({
      execute: () => {
        throw new Error('Worker required.');
      },
    }),
  );
  for (const provider of platformProviderKeys)
    registry.register(
      createPlatformTaskHandler(provider, {
        execute: () => Promise.reject(new Error('Web process cannot connect to platforms.')),
      }),
    );
  const artifacts = new SqliteArtifactStore(database.client, config.bootstrap.dataRoot.value);
  const recruitmentMailRepository = new SqliteRecruitmentMailRepository(database.client);
  const interviewResearchRepository = new SqliteInterviewResearchRepository(database.client);
  const resumeDeletion = new ResumeDeletionService({
    repository: new SqliteResumeDeletionRepository(
      database.client,
      new SqliteProfileDerivedDataManager(database.client),
      new SqliteAgentRunCleanup(database.client),
    ),
    artifacts: new SqliteArtifactStore(database.client, config.bootstrap.dataRoot.value),
    clock,
  });
  registry.register(
    createSourceSyncTaskHandler({
      run: () => Promise.reject(new Error('Web process cannot execute source synchronization.')),
    }),
  );
  registry.register(
    createSourceHealthTaskHandler({
      check: () => Promise.reject(new Error('Web process cannot execute health checks.')),
    }),
  );
  registry.register(createCleanupTaskHandler({ unavailable: true }));
  registry.register(createMailboxSyncRegistrationHandler());
  registry.register(createResumeProfileTaskHandler({ unavailable: true }));
  registry.register(createResumePolishTaskHandler({ unavailable: true }));
  registry.register(createResumePdfExportTaskHandler());
  registry.register(createResumeDeletionTaskHandler(resumeDeletion));
  registry.register(createExperienceResearchTaskHandler({ unavailable: true }));
  const matchingHandler = createMatchRevisionTaskHandler(null);
  registry.register(matchingHandler);
  const singleScoring = createManualJobScoreTaskHandler({
    analysis: createJobAnalysis({ unavailable: true }),
    matching: matchingHandler,
    // Web 进程不执行模型任务，开关读取结果不影响实际执行，保持与 Worker 同一装配签名。
    adviceEnabled: () => false,
  });
  registry.register(singleScoring);
  registry.register(createBatchJobScoreTaskHandler(singleScoring));

  const queue = new SqliteTaskRepository(database.client);
  const tasks = new TaskService(
    { queue, clock, ids },
    registry,
    process.env.TASK_HOST_TOKEN
      ? {
          notifyCancellation: (taskId) => {
            void requestTaskService({
              dataRoot: config.bootstrap.dataRoot.value,
              configuration: taskHostConfiguration(config),
              method: 'cancel',
              value: { taskId },
            }).catch(() => undefined);
          },
        }
      : null,
    new SqliteInterviewTaskRetryCoordinator(database.client, queue),
  );
  const interviewTaskPublisher = new SqliteInterviewTaskPublisher({
    client: database.client,
    tasks,

    research: interviewResearchRepository,
  });
  const resumes = new ResumeProfileWorkflow({
    files: new NodeResumeFileReader(),
    imports: new ResumeImportService({
      artifacts,
      documents: new SqliteResumeDocumentRepository(database.client),
      clock,
      ids,
    }),
    profiles: candidateProfiles,
    tasks,
  });
  const sourceRepository = new SqliteSourceManagementRepository(database.client, blockedSources);
  const jobIntakePolicy = new ProfileJobIntakePolicy(profileRepository);
  const sources = new SourceManagementService({
    sources: sourceRepository,
    tasks,
    ids,
    jobIntakePolicy,
    activeChannel: () => settings.get().sourceSync.channel,
  });
  const schedules = new ScheduleService({ queue, clock, ids }, registry);
  const sourceSchedules = new SourceScheduleReconciliationService({
    sources: sourceRepository,
    schedules,
    jobIntakePolicy,
    activeChannel: () => settings.get().sourceSync.channel,
    automation: () => settings.get().sourceAutomation,
    overrides: () => settings.sourceScheduleOverrides(),
  });
  if (!options.sourcesInitializedByHost) sourceSchedules.reconcile();
  // 每个平台只装配本地投影和任务发布端口，读取快照不会创建浏览器会话。
  const platformProfiles = new ProfilePlatformSearchProvider(profileRepository);
  const platformServices = Object.fromEntries(
    platformProviderKeys.map((key) => [
      key,
      new WebPlatformService(
        new SqlitePlatformRepository(database.client, key),
        tasks,
        key,
        platformProfiles,
        () => preferences.platform(key).enabled,
      ),
    ]),
  ) as Record<PlatformProviderKey, WebPlatformService>;
  const services: WebApplicationServices = {
    ...platformServices,
    extensions: {
      list: () => extensions.list(),
      enabledPlatforms: () => extensions.enabledPlatforms(),
      set: (id, enabled) => {
        extensions.set(id, enabled, () => {
          // 行业开关与计划同事务提交；平台断开在 Worker 同平台队列中串行执行。
          const provider = platformProviderKeys.find((key) => id === 'platform.' + key);
          if (provider) {
            if (!enabled) platformServices[provider].release(preferences.platform(provider).epoch);
          } else sourceSchedules.reconcile();
        });
      },
    },
    platformActivity: new PlatformActivityService(
      new SqlitePlatformActivityRepository(database.client),
    ),
    dashboard: new DashboardQueryService(createDashboardReadModel(database.client)),
    jobs,
    webJobs,
    webJobDetails: new WebJobDetailService({
      jobs,
      trace: new SqliteWebJobTraceRepository(
        database.client,
        new SqliteJobHistoryReader(database.client),
        profileRepository,
        new SqliteTaskRelationStatusReader(database.client),
      ),
    }),
    sources,
    webSources: new WebSourceService({
      repository: base.services.webSources,
      sources,
      tasks,
      configureSchedule: (sourceId, value) => {
        settings.setSourceSchedule(sourceId, value);
        sourceSchedules.reconcile();
      },
    }),
    usage: new UsageService(
      new SqliteUsageRepository(database.client),
      Number(process.env.MODEL_USD_TO_CNY_RATE ?? '7.2'),
    ),
    diagnostics: new WebDiagnosticsService({
      tasks,
      repository: new SqliteWebDiagnosticsRepository(database.client),
    }),
    resumeDeletion: new WebResumeDeletionService({ deletion: resumeDeletion, tasks }),
    resumes,
    resumePolish: new ResumePolishService({
      profiles: profileRepository,
      suggestions: new SqliteResumePolishSuggestionStore(database.client),
      tasks,
      ids,
    }),
    resumeTemplates: new ResumeTemplateService({
      drafts: new SqliteResumeDraftRepository(database.client),
      profiles: profileRepository,
      artifacts,
      tasks,
      clock,
      ids,
    }),
    tasks,
    profiles,
    webProfiles,
    matches: new MatchWorkflowService({
      matching: new SqliteMatchingRepository(
        database.client,
        new SqliteMatchingJobReader(database.client),
        new SqliteProfileIdentityReader(database.client),
        new SqliteAgentRunStore(database.client),
      ),
      profiles: profileRepository,
      tasks,
      ids,
    }),
    settings,
    mailboxes,
    calendar: new WebCalendarQueryService(new CalendarQueryService(recruitmentMailRepository)),
    applications: new WebApplicationProgressService(
      new ApplicationProgressQueryService(recruitmentMailRepository),
    ),
    sourceSchedules,
    aiSessions: new AiSessionService({
      repository: new SqliteAiSessionRepository(database.client),
      profiles: profileRepository,
      tasks,
      clock,
      ids,
    }),
    experiences: new InterviewExperienceService({
      repository: new SqliteInterviewExperienceRepository(database.client),
      artifacts,
      clock,
      ids,
    }),
    research: new ExperienceResearchService({
      delivery: new NodeResearchDelivery(config.bootstrap.dataRoot.value),
      repository: interviewResearchRepository,
      artifacts,
      tasks,
      taskPublisher: interviewTaskPublisher,
      clock,
      ids,
    }),
  };
  const pricing = new ModelPriceSettings(config.bootstrap.dataRoot.value);
  const gmailClientId = config.mail.gmail.clientId.value;
  const microsoftClientId = config.mail.microsoftGraph.clientId.value;
  return {
    services,
    pricing: {
      list: () => pricing.list(config.model),
      save: (input) => {
        pricing.save(input);
      },
      remove: (input) => {
        pricing.remove(input);
      },
    },
    dataRoot: config.bootstrap.dataRoot.value,
    async ensureTaskHost() {
      if (fixtureIdentity) return;
      if (!process.env.TASK_HOST_TOKEN)
        throw new Error('请通过 Web 启动器运行，页面进程不能创建任务宿主。');
      const workspaceRoot = process.env.JOBHUNTER_WORKSPACE_ROOT ?? process.cwd();
      await ensureConfiguredTaskHost(config, {
        entry: pathToFileURL(path.join(workspaceRoot, 'apps/web/src/server/task-thread-main.ts')),
      });
    },
    mailOAuth: {
      gmail:
        gmailClientId === null
          ? null
          : {
              clientId: gmailClientId,
              ...(config.mail.gmail.clientSecret.value
                ? { clientSecret: config.mail.gmail.clientSecret.value.reveal() }
                : {}),
              redirectUri: `${config.mail.webBaseUrl.value}/api/mailboxes/oauth/gmail/callback`,
            },
      microsoftGraph:
        microsoftClientId === null
          ? null
          : {
              clientId: microsoftClientId,
              ...(config.mail.microsoftGraph.clientSecret.value
                ? { clientSecret: config.mail.microsoftGraph.clientSecret.value.reveal() }
                : {}),
              redirectUri: `${config.mail.webBaseUrl.value}/api/mailboxes/oauth/microsoft-graph/callback`,
              tenant: config.mail.microsoftGraph.tenant.value,
            },
    },
    close: () => {
      database.close();
    },
  };
}

/** 完整业务入口复用查询实例的连接；并发写请求共用一次扩展装配。 */
export async function getWebContainer(): Promise<WebApplicationContainer> {
  return (await getSharedWebRuntime()).complete();
}

/** 写入口在发布工作前确认中央服务可用；服务崩溃后下一次操作按需恢复，读页面不撤销显式停止。 */
export async function getWebMutationContainer(): Promise<WebApplicationContainer> {
  const container = await getWebContainer();
  // 独立临时浏览器夹具提供合成执行器，不能连接用户模型、邮箱或浏览器会话。
  await container.ensureTaskHost();
  return container;
}

/** 浏览器夹具专用内存凭据库，避免端到端测试访问用户的系统凭据。 */
function createBrowserFixtureCredentialVault(): {
  put(ref: string, values: Readonly<Record<string, string>>): Promise<void>;
  get(ref: string): Promise<Readonly<Record<string, string>>>;
  revoke(ref: string): Promise<void>;
} {
  const values = new Map<string, Readonly<Record<string, string>>>([
    ['os:jobhunter/mail/browser-fixture-qq', { password: 'fixture-authorization-code' }],
  ]);
  return {
    put(ref, credential) {
      values.set(ref, { ...credential });
      return Promise.resolve();
    },
    get(ref) {
      const credential = values.get(ref);
      return credential
        ? Promise.resolve({ ...credential })
        : Promise.reject(new Error('Fixture credential is unavailable.'));
    },
    revoke(ref) {
      values.delete(ref);
      return Promise.resolve();
    },
  };
}
