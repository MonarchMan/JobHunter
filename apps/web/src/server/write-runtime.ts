import {
  ModelPriceSettings,
  priceSettingSchema,
  type ManagedPrice,
} from '@jobhunter/common/config/pricing-settings';
import { backfillModelRequestPricing } from '@jobhunter/common/usage/repricing';
import { SqliteModelRequestRepository } from '@jobhunter/common/persistence/model-request-repository';
import {
  platformProviderKeys,
  type PlatformProviderKey,
} from '@jobhunter/recruitment/contracts/platform';
import { SqliteResumePolishSuggestionStore } from '@jobhunter/user/persistence/resume-polish-suggestion-store';
import { NodeResearchDelivery } from '@jobhunter/user/persistence/research-delivery';
import { AiSessionService } from '@jobhunter/user/ai/service';
import { AiReplyExecutor } from '@jobhunter/user/ai/reply';
import { createAiPromptService } from './ai-prompts.js';
import { SqliteAiSessionRepository } from '@jobhunter/user/persistence/ai-session-repository';
import type { UsageService } from '@jobhunter/common/usage';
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
import type { WebCalendarQueryService } from '@jobhunter/recruitment/calendar/web-calendar-query-service';
import { ApplicationProgressQueryService } from '@jobhunter/recruitment/applications/application-progress-service';
import { WebApplicationProgressService } from '@jobhunter/recruitment/applications/web-application-progress-service';
import type { DashboardQueryService } from './dashboard/query-service.js';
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
import { collectionRetryGuards } from '@jobhunter/recruitment/sync/collection-retry';
import { SqliteSyncRepository } from '@jobhunter/recruitment/persistence/sync-repository';
import { createSourceJobDetailTaskHandler } from '@jobhunter/recruitment/sync/job-detail-handler';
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
  reconcileMailboxSchedules,
} from '@jobhunter/recruitment/mail-application';
import type { AppConfig } from '@jobhunter/common/config/index';
import { createAppModelClient } from '@jobhunter/common/models';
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
import { SqlitePlatformActivityRepository } from '@jobhunter/recruitment/persistence/platform-activity-repository';
import { SqlitePlatformRepository } from '@jobhunter/recruitment/persistence/platform-repository';
import {
  EncryptedFileCredentialVault,
  FileMailboxConfigStore,
  MailRuntimeStateStore,
} from '@jobhunter/recruitment/mail-config';
import { mailConnectorMetadata } from '@jobhunter/recruitment/mail-metadata';
import path from 'node:path';
import {
  createWebQueryRuntime,
  type WebQueryRuntime,
  type WebRuntimeOptions,
} from './query-runtime.js';
import { browserFixtureIdentity } from './browser-test-isolation.js';
import { createBrowserTestAiModel } from './browser-test-ai-model.js';
import {
  ensureConfiguredTaskHost,
  requestTaskService,
  taskHostConfiguration,
} from '@jobhunter/common/task-host-runtime';
import { pathToFileURL } from 'node:url';
import type { ExtensionService } from '@jobhunter/recruitment/extensions';
import {
  createMaintenanceSettingsService,
  type MaintenanceSettingsService,
} from './maintenance-settings.js';

/** 模块数据结构或契约。 */
export interface WebApplicationServices extends Readonly<
  Record<PlatformProviderKey, WebPlatformService>
> {
  readonly extensions: Pick<
    ExtensionService,
    'list' | 'enabledPlatforms' | 'sourceIndustryFilter' | 'enabledJobSubfamilies'
  > & {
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
  readonly activity: () => { revision: string; active: boolean };
  readonly diagnostics: WebDiagnosticsService;
  readonly usage: UsageService;
  readonly resumeDeletion: WebResumeDeletionService;
  readonly resumes: ResumeProfileWorkflow;
  readonly resumePolish: ResumePolishService;
  readonly resumeTemplates: ResumeTemplateService;
  readonly matches: MatchWorkflowService;
  readonly settings: Pick<SystemSettingsService, 'get' | 'sourceScheduleOverrides' | 'update'>;
  readonly mailboxes: MailboxSettingsService;
  readonly maintenance: MaintenanceSettingsService;
  readonly calendar: WebCalendarQueryService;
  readonly applications: WebApplicationProgressService;
  readonly sourceSchedules: SourceScheduleReconciliationService;
  readonly aiSessions: AiSessionService;
  readonly aiPrompts: ReturnType<typeof createAiPromptService>;
  readonly aiReplies: AiReplyExecutor;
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

/** 独立入口自行创建查询实例，装配失败时负责释放连接。 */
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
export function completeWebContainer(base: WebQueryRuntime): WebApplicationContainer {
  const {
    config,
    options,
    database,
    preferences,
    recruitmentMailRepository,
    ids,
    clock,
    jobs,
    profileRepository,
    candidateProfiles,
    profiles,
  } = base;
  const { settings, extensions, webJobs, webProfiles } = base.services;
  const blockedSources = (): ReadonlySet<string> => extensions.blockedSources();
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
    onChange: () => {
      reconcileMailboxSchedules({
        configs: mailboxStore.listSnapshot(),
        schedules,
        createId: () => ids.generate(),
      });
    },
  });
  const registry = new HandlerRegistry();
  const guards = collectionRetryGuards(
    new SqliteSyncRepository(database.client, blockedSources),
    extensions,
  );
  registry.register(createBackupTaskHandler());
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
      guards.platform(provider),
    );
  const artifacts = new SqliteArtifactStore(database.client, config.bootstrap.dataRoot.value);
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
    guards.sync,
  );
  registry.register(
    createSourceJobDetailTaskHandler({
      run: () =>
        Promise.reject(new Error('Web process cannot execute job detail synchronization.')),
    }),
    guards.detail,
  );
  registry.register(
    createSourceHealthTaskHandler({
      check: () => Promise.reject(new Error('Web process cannot execute health checks.')),
    }),
    guards.health,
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

  const queue = SqliteTaskRepository.forRegistry(database.client, registry);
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
  const maintenance = createMaintenanceSettingsService(database.client, schedules);
  const sourceSchedules = new SourceScheduleReconciliationService({
    sources: sourceRepository,
    schedules,
    jobIntakePolicy,
    activeChannel: () => settings.get().sourceSync.channel,
    automation: () => settings.get().sourceAutomation,
    overrides: () => settings.sourceScheduleOverrides(),
  });
  const aiSessions = new AiSessionService({
    repository: new SqliteAiSessionRepository(database.client),
    profiles: profileRepository,
    clock,
    ids,
  });
  const modelRequests = new SqliteModelRequestRepository(database.client);
  const aiPrompts = createAiPromptService(database.client, clock, config.bootstrap.dataRoot.value);
  const aiReplies = new AiReplyExecutor({
    service: aiSessions,
    prompts: aiPrompts,
    model: fixtureIdentity ? createBrowserTestAiModel() : createAppModelClient(config),
    saveRequest: (record) => {
      modelRequests.saveStandalone('ai.reply', record);
    },
  });
  if (!options.sourcesInitializedByHost)
    sourceSchedules.changeAndReconcile(() => settings.applySourceSyncChannelSelection());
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
      enabledJobSubfamilies: () => extensions.enabledJobSubfamilies(),
      sourceIndustryFilter: (keys) => extensions.sourceIndustryFilter(keys),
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
    dashboard: base.services.dashboard,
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
      schedules: sourceSchedules,
      configureSchedule: (sourceId, value) => {
        settings.setSourceSchedule(sourceId, value);
      },
    }),
    usage: base.services.usage,
    activity: () => queue.activity(),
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
    settings: {
      get: () => settings.get(),
      sourceScheduleOverrides: () => settings.sourceScheduleOverrides(),
      update: (mutation) => sourceSchedules.changeAndReconcile(() => settings.update(mutation)),
    },
    mailboxes,
    maintenance,
    calendar: base.services.calendar,
    applications: new WebApplicationProgressService(
      new ApplicationProgressQueryService(recruitmentMailRepository),
    ),
    sourceSchedules,
    aiSessions,
    aiPrompts,
    aiReplies,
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
        const entry = priceSettingSchema.parse(input);
        pricing.save(entry);
        // 与 cc-switch 一致，只回填该报价身份下原先缺价的请求，不重算已有金额。
        backfillModelRequestPricing(
          new SqliteModelRequestRepository(database.client),
          pricing,
          entry,
        );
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
