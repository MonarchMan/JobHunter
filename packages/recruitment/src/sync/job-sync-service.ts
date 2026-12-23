import {
  contentHash,
  parseId,
  type Clock,
  type IdGenerator,
  type JobSourceId,
  type SyncRunId,
  type UtcInstant,
} from '@jobhunter/common/domain';
import {
  decideExplicitClosure,
  decideJobMerge,
  decideMissingTransition,
  decideObservedTransition,
  canonicalizeJobTaxonomy,
} from '@jobhunter/recruitment/domain';
import {
  canonicalizeOfficialUrl,
  sourceTransport,
  discoveredJobSchema,
  isSourceError,
  SourceError,
  type AdapterRegistry,
  type DiscoveredJob,
  type DiscoveryEvent,
  type SourceHttpClient,
  type NormalizedSourceJob,
  type SourcePageClient,
} from '@jobhunter/recruitment/source-contracts';
import type { RepositorySet, UnitOfWork } from '../ports/unit-of-work.js';
import { detailConcurrencyKey } from './model.js';
import type { SyncCoverage, SyncRunStats, SyncSourceRecord, SyncTrigger } from './model.js';
import type { JobIntakePolicy } from '../contracts/job-intake.js';
import { classifyJobRegion } from './region-policy.js';
import { FamilyScope } from './family-scope.js';
/** 单轮延后补全的冻结输入。 */
type DetailItems = Map<
  string,
  { listContentHash: string; adapterVersion: string; discovered: DiscoveredJob }
>;

/** 应用层数据结构或端口契约。 */
interface MutableSyncRunStats {
  discovered: number;
  created: number;
  unchanged: number;
  revised: number;
  restored: number;
  staled: number;
  closed: number;
  isolated: number;
  skippedNonDomestic: number;
  skippedUnknownRegion: number;
  skippedOutOfScope: number;
  skippedMissingOfficialBody: number;
  followupEnqueued: number;
}

/** 应用层使用的类型约束。 */
export type JobSyncResult =
  | { readonly kind: 'conflict'; readonly runId: SyncRunId }
  | {
      readonly kind: 'completed';
      readonly runId: SyncRunId;
      readonly status: 'succeeded' | 'partial' | 'failed' | 'cancelled';
      readonly coverage: SyncCoverage;
      readonly stats: SyncRunStats;
      readonly errorCategory: string | null;
      readonly errorSummary: string | null;
      /** 本运行新增或内容修订的职位 ID 集合（去重、保持发现顺序），供同步任务评分阶段消费。 */
      readonly scorableJobIds: readonly string[];
      /** 仅在当前进程内交给 Worker 判定基础设施暂态错误，不得持久化或序列化。 */
      readonly failureCause?: unknown;
    };

/** 应用层数据结构或端口契约。 */
export interface JobSyncServiceOptions {
  readonly normalizerVersion: string;
  readonly unseenBatchSize?: number;
}

/** 创建空的同步统计累加器。 */
function emptyStats(): MutableSyncRunStats {
  return {
    discovered: 0,
    created: 0,
    unchanged: 0,
    revised: 0,
    restored: 0,
    staled: 0,
    closed: 0,
    isolated: 0,
    skippedNonDomestic: 0,
    skippedUnknownRegion: 0,
    skippedOutOfScope: 0,
    skippedMissingOfficialBody: 0,
    followupEnqueued: 0,
  };
}

/** 将可变统计快照转换为只读结果。 */
function immutableStats(stats: MutableSyncRunStats): SyncRunStats {
  return { ...stats };
}

/** 校验同步统计不出现负数或非法计数。 */
function assertStats(stats: MutableSyncRunStats): void {
  const outcomes =
    stats.created +
    stats.unchanged +
    stats.revised +
    stats.isolated +
    stats.skippedNonDomestic +
    stats.skippedUnknownRegion +
    stats.skippedOutOfScope +
    stats.skippedMissingOfficialBody;
  if (outcomes !== stats.discovered || Object.values(stats).some((value) => value < 0)) {
    throw new Error('Sync statistics invariant failed.');
  }
}

/** 编排来源读取、职位规范化、去重和后续派生任务。 */
export class JobSyncService {
  readonly #uow: UnitOfWork;
  readonly #registry: AdapterRegistry;
  readonly #http: SourceHttpClient;
  readonly #page: SourcePageClient | undefined;
  readonly #clock: Clock;
  readonly #ids: IdGenerator;
  readonly #normalizerVersion: string;
  readonly #unseenBatchSize: number;
  readonly #jobIntakePolicy: JobIntakePolicy | undefined;

  /** 执行应用组件对外暴露的操作。 */
  public constructor(input: {
    readonly uow: UnitOfWork;
    readonly registry: AdapterRegistry;
    readonly http: SourceHttpClient;
    readonly page?: SourcePageClient;
    readonly clock: Clock;
    readonly ids: IdGenerator;
    readonly jobIntakePolicy?: JobIntakePolicy;
    readonly options: JobSyncServiceOptions;
  }) {
    this.#uow = input.uow;
    this.#registry = input.registry;
    this.#http = input.http;
    this.#page = input.page;
    this.#clock = input.clock;
    this.#ids = input.ids;
    this.#normalizerVersion = input.options.normalizerVersion;
    this.#unseenBatchSize = input.options.unseenBatchSize ?? 100;
    this.#jobIntakePolicy = input.jobIntakePolicy;
  }

  /** 只记录已有职位的身份观察和生命周期，不替换正文或创建评分。 */
  #recordObservationWithoutContent(input: {
    readonly sourceId: JobSourceId;
    readonly runId: SyncRunId;
    readonly job: DiscoveredJob;
    readonly observedAt: UtcInstant;
    readonly explicitNotFound: boolean;
    readonly policyVersion: string;
    readonly stats: MutableSyncRunStats;
  }): void {
    this.#uow.run(({ jobs }) => {
      const current = jobs.findCurrent({
        sourceId: input.sourceId,
        externalJobId: input.job.externalJobId,
      });
      if (!current) return;
      jobs.setSourcePayloadHash(current.jobId, null);
      jobs.recordObservation({
        jobId: current.jobId,
        syncRunId: input.runId,
        jobRevisionId: current.revisionId,
        observedAt: input.observedAt,
      });
      const transition = input.explicitNotFound
        ? decideExplicitClosure(current.lifecycle, input.observedAt)
        : decideObservedTransition(current.lifecycle, input.observedAt);
      jobs.persistStatus({
        jobId: current.jobId,
        lifecycle: transition.next,
        syncRunId: input.runId,
        eventId: transition.event ? this.#ids.generate() : null,
        fromStatus: current.lifecycle.status,
        reason: transition.event?.reason ?? null,
        occurredAt: input.observedAt,
        evidence: { policyVersion: input.policyVersion, sourceUrl: input.job.sourceUrl },
      });
      if (transition.event?.reason === 'reobserved') input.stats.restored += 1;
      if (transition.event?.reason === 'explicitly_closed') input.stats.closed += 1;
    });
  }

  async #processJob(input: {
    readonly transport: ReturnType<typeof sourceTransport>;
    readonly source: SyncSourceRecord;
    readonly runId: SyncRunId;
    readonly adapter: ReturnType<AdapterRegistry['resolve']>['adapter'];
    readonly config: unknown;
    readonly eventJob: unknown;
    readonly scope: FamilyScope;
    readonly policy: JobIntakePolicy | undefined;
    readonly details: DetailItems;
    readonly signal: AbortSignal;
    readonly stats: MutableSyncRunStats;
    /** 收集本运行新增/修订的职位 ID，供提交后自动评分回调使用。 */
    readonly onCommittedJob: (id: string) => void;
  }): Promise<void> {
    const observedAt = this.#clock.now();
    const discovered = discoveredJobSchema.parse(input.eventJob);
    const job: DiscoveredJob = {
      ...discovered,
      sourceUrl: canonicalizeOfficialUrl(
        discovered.sourceUrl,
        input.adapter.metadata.officialHosts,
      ),
    };
    // 1、业务过滤和缺正文只阻止内容写入。官网仍发布该 ID，已有职位必须登记已见。
    const observeWithoutContent = (explicitNotFound = false): void => {
      this.#recordObservationWithoutContent({
        sourceId: input.source.id,
        runId: input.runId,
        job,
        observedAt,
        explicitNotFound,
        policyVersion: input.source.syncPolicyVersion,
        stats: input.stats,
      });
    };
    if (job.skip?.reason === 'missing_official_body') {
      input.scope.observe(job.raw, null);
      observeWithoutContent();
      input.stats.skippedMissingOfficialBody += 1;
      return;
    }
    // 列表证据充分时先执行同一岗位策略。类别未知仍取详情，不能用关键词替代归类。
    const family = input.policy && input.adapter.listFamily?.(job.raw);
    if (family && family !== '其他' && !input.policy.accepts({ jobFamily: family })) {
      input.scope.observe(job.raw, family);
      observeWithoutContent();
      input.stats.skippedOutOfScope += 1;
      return;
    }
    // 仅在所有地点均明确位于境外时提前跳过。空地点和混合地点留给详情核验。
    const evidence = input.adapter.detailEvidence?.(job.raw);
    if (
      evidence?.locations.length &&
      evidence.locations.every((location) => classifyJobRegion([location]) === 'non_domestic')
    ) {
      input.scope.observe(job.raw, family ?? null);
      observeWithoutContent();
      input.stats.skippedNonDomestic += 1;
      return;
    }
    // 官网来源哈希只标识列表输入，详情补全不会改变它。
    const listContentHash = contentHash(job.raw);
    const cachedDetail =
      input.adapter.metadata.capabilities.detail !== 'inline'
        ? this.#uow.run(({ sync }) =>
            sync.getCachedJobDetail(
              input.source.id,
              job.externalJobId,
              listContentHash,
              input.adapter.metadata.version,
            ),
          )
        : null;
    const detailCacheIsCurrent = cachedDetail?.listContentHash === listContentHash;
    // 修改时间随列表参与哈希，跨日复用仍以原始抓取时间为起点。
    const cacheHours = evidence?.hasUpdateTime ? 36 : 6;
    const requiredDetailIsCurrent =
      detailCacheIsCurrent &&
      observedAt >= cachedDetail.fetchedAt &&
      observedAt - cachedDetail.fetchedAt < cacheHours * 60 * 60_000;
    let detail: unknown = cachedDetail?.detail ?? null;

    let normalized: NormalizedSourceJob | null = null;
    let fetchingDetail = false;
    let missingBody = false;
    try {
      // 1、必需详情在事务外获取。传输故障中断本轮，单条内容错误在下方隔离。
      if (input.adapter.metadata.capabilities.detail === 'required') {
        if (!input.adapter.fetchDetail)
          throw new SourceError('invalid_config', 'Required-detail adapter lacks fetchDetail.');
        if (!requiredDetailIsCurrent) {
          fetchingDetail = true;
          detail = await input.adapter.fetchDetail(job, {
            sourceId: input.source.id,
            companyId: input.source.companyId,
            config: input.config,
            requestId: `${input.runId}:${job.externalJobId}:required-detail`,
            signal: input.signal,
            timeoutMs: input.source.syncPolicy.requestTimeoutMs,
            ...input.transport,
          });
          input.signal.throwIfAborted();
          fetchingDetail = false;
          missingBody = input.adapter.hasMissingOfficialBody?.(detail) ?? false;
        }
      }
      // 2、已核验的空详情无法构成规范职位。观察写入放在解析异常处理之外，避免隔离存储故障。
      if (!missingBody) {
        const normalizedSourceJob = await input.adapter.normalize(
          { discovered: job, detail },
          { sourceId: input.source.id, companyId: input.source.companyId, config: input.config },
        );
        input.signal.throwIfAborted();
        const taxonomy = canonicalizeJobTaxonomy(normalizedSourceJob.job);
        normalized = {
          ...normalizedSourceJob,
          job: {
            ...normalizedSourceJob.job,
            jobFamily: taxonomy.jobFamily,
            jobSubfamily: taxonomy.jobSubfamily,
          },
        };
        if (
          normalized.job.sourceId !== input.source.id ||
          normalized.job.companyId !== input.source.companyId ||
          normalized.job.externalJobId !== job.externalJobId
        ) {
          throw new SourceError('parse_changed', 'Adapter normalization changed source identity.');
        }
      }
    } catch (error) {
      // 2.a、取消属于运行中断，不伪装成解析失败或污染条目隔离统计。
      if (input.signal.aborted) throw error;
      if (isSourceError(error) && !['parse_changed', 'not_found'].includes(error.category))
        throw error;
      // 2.b、只有核对过身份的详情能证明关闭，接口不存在仍作为单条失败处理。
      if (fetchingDetail && isSourceError(error) && error.closedJobId === job.externalJobId) {
        observeWithoutContent(true);
        input.stats.unchanged++;
        return;
      }
      input.stats.isolated += 1;
      this.#uow.run(({ sync }) => {
        sync.recordItemFailure({
          id: this.#ids.generate(),
          runId: input.runId,
          sourceId: input.source.id,
          externalJobId: job.externalJobId,
          stage: fetchingDetail
            ? 'detail'
            : isSourceError(error) && error.safeDiagnostic.includes('identity')
              ? 'identity'
              : 'normalize',
          errorCategory: isSourceError(error) ? error.category : 'internal',
          errorSummary: isSourceError(error)
            ? error.safeDiagnostic
            : fetchingDetail
              ? 'Detail validation failed.'
              : 'Adapter normalization failed.',
          sourceUrl: job.sourceUrl,
          occurredAt: observedAt,
        });
      });
      observeWithoutContent();
      return;
    }

    if (!normalized || normalized.missingOfficialBody) {
      input.scope.observe(job.raw, null);
      observeWithoutContent();
      input.stats.skippedMissingOfficialBody += 1;
      return;
    }
    // 3、只缓存经归一化及身份校验的必需详情；复用时不延长原有效期。
    if (input.adapter.metadata.capabilities.detail === 'required' && !requiredDetailIsCurrent) {
      this.#uow.run(({ sync }) => {
        sync.recordJobDetailSuccess({
          sourceId: input.source.id,
          externalJobId: job.externalJobId,
          listContentHash,
          adapterVersion: input.adapter.metadata.version,
          detail,
          fetchedAt: this.#clock.now(),
        });
      });
    }

    input.scope.observe(job.raw, normalized.job.jobFamily);
    const region = classifyJobRegion(normalized.job.locations);
    if (region === 'non_domestic') {
      observeWithoutContent();
      input.stats.skippedNonDomestic += 1;
      return;
    }
    if (region === 'unknown') {
      observeWithoutContent();
      input.stats.skippedUnknownRegion += 1;
      return;
    }

    if (input.policy && !input.policy.accepts(normalized.job)) {
      observeWithoutContent();
      input.stats.skippedOutOfScope += 1;
      return;
    }

    let changedJobId: string | undefined;
    this.#uow.run(({ jobs }) => {
      const current = jobs.findCurrent({
        sourceId: input.source.id,
        externalJobId: job.externalJobId,
      });
      const decision = decideJobMerge(current, normalized.job);
      if (decision.type === 'unchanged') {
        if (!current) throw new Error('An unchanged merge requires a current job revision.');
        // 列表变化可能不影响标准化正文，仍须在观察事务内使旧详情任务失效。
        jobs.setSourcePayloadHash(current.jobId, listContentHash);
        jobs.recordObservation({
          jobId: decision.jobId,
          syncRunId: input.runId,
          jobRevisionId: current.revisionId,
          observedAt,
        });
        input.stats.unchanged += 1;
      } else {
        const jobId =
          decision.type === 'create' ? parseId(this.#ids.generate(), 'Job') : decision.jobId;
        jobs.persistMutation({
          decision,
          jobId,
          revisionId: this.#ids.generate(),
          statusEventId: this.#ids.generate(),
          sourcePayloadHash: listContentHash,
          sourceUrl: job.sourceUrl,
          normalizerVersion: this.#normalizerVersion,
          syncRunId: input.runId,
          observedAt,
        });
        if (decision.type === 'create') input.stats.created += 1;
        else input.stats.revised += 1;
        changedJobId = jobId;
      }

      if (current) {
        const transition = decideObservedTransition(current.lifecycle, observedAt);
        jobs.persistStatus({
          jobId: current.jobId,
          lifecycle: transition.next,
          syncRunId: input.runId,
          eventId: transition.event ? this.#ids.generate() : null,
          fromStatus: current.lifecycle.status,
          reason: transition.event?.reason ?? null,
          occurredAt: observedAt,
          evidence: {
            policyVersion: input.source.syncPolicyVersion,
            sourcePayloadHash: listContentHash,
            sourceUrl: job.sourceUrl,
          },
        });
        if (transition.event) input.stats.restored += 1;
      }
    });
    // 4、职位事务成功后收集待补全项，整轮结束再原子入队。
    if (
      input.adapter.metadata.capabilities.detail === 'deferred' &&
      !detailCacheIsCurrent &&
      !job.externalJobId.startsWith('-')
    ) {
      input.details.set(job.externalJobId, {
        listContentHash,
        adapterVersion: input.adapter.metadata.version,
        discovered: job,
      });
    }
    if (changedJobId !== undefined) input.onCommittedJob(changedJobId);
  }

  /** 处理应用类内部的辅助逻辑。 */
  #source(sourceId: JobSourceId): SyncSourceRecord | null {
    return this.#uow.run(({ sync }) => sync.getSource(sourceId));
  }

  /** 分批读取以限制内存，所有批次共用运行收尾事务，禁止中途提交缺失。 */
  #processUnseen(input: {
    readonly source: SyncSourceRecord;
    readonly runId: SyncRunId;
    readonly stats: MutableSyncRunStats;
    readonly repositories: RepositorySet;
  }): void {
    const { jobs, sync } = input.repositories;
    for (;;) {
      const unseen = sync.findUnseenJobs(input.source.id, input.runId, this.#unseenBatchSize);
      if (unseen.length === 0) return;
      for (const current of unseen) {
        const transition = decideMissingTransition(
          current.lifecycle,
          'complete',
          input.source.syncPolicy,
          this.#clock.now(),
        );
        jobs.persistStatus({
          jobId: current.jobId,
          lifecycle: transition.next,
          syncRunId: input.runId,
          eventId: transition.event ? this.#ids.generate() : null,
          fromStatus: current.lifecycle.status,
          reason: transition.event?.reason ?? null,
          occurredAt: this.#clock.now(),
          evidence: { policyVersion: input.source.syncPolicyVersion, coverage: 'complete' },
        });
        sync.markMissingProcessed(input.runId, current.jobId);
        if (transition.event?.reason === 'missing_threshold_stale') input.stats.staled += 1;
        if (transition.event?.reason === 'missing_threshold_closed') input.stats.closed += 1;
      }
    }
  }

  /** 执行一次来源同步并提交完整/部分覆盖结果。 */
  public async run(
    // 1、创建同步运行；2、分页读取来源；3、规范化并写入职位；4、完成统计并安排派生任务。
    command: {
      readonly sourceId: JobSourceId;
      readonly trigger: SyncTrigger;
      readonly onCommittedJob?: (id: string) => void;
    },
    signal: AbortSignal,
  ): Promise<JobSyncResult> {
    const policy = this.#jobIntakePolicy?.snapshot?.() ?? this.#jobIntakePolicy;
    if (policy && !policy.isReady()) {
      throw new SourceError('invalid_config', '请先在个人资料中确认目标岗位，再同步职位。');
    }
    const source = this.#source(command.sourceId);
    if (!source?.enabled) throw new SourceError('invalid_config', 'Source is not enabled.');
    const registered = this.#registry.resolve(source.adapterKey, source.config);
    const startedAt = this.#clock.now();
    const start = this.#uow.run(({ sync }) =>
      sync.startRun({
        id: parseId(this.#ids.generate(), 'SyncRun'),
        sourceId: source.id,
        trigger: command.trigger,
        coverage: 'unknown',
        adapterVersion: registered.metadata.version,
        normalizerVersion: this.#normalizerVersion,
        syncPolicyVersion: source.syncPolicyVersion,
        sourceConfigHash: contentHash(source.config),
        cursorIn: source.cursor,
        startedAt,
      }),
    );
    if (start.kind === 'conflict') return { kind: 'conflict', runId: start.runId };

    const runId = start.runId;
    const stats = emptyStats();
    const details: DetailItems = new Map();
    const scorableJobIds: string[] = [];
    let lastProgressAt: number | null = null;
    let completion: Extract<DiscoveryEvent, { type: 'complete' }> | null = null;
    let runError: unknown = null;
    const resources = new AsyncDisposableStack();
    try {
      // 发现与按需详情沿用本轮传输边界；探活、异步补全和下一次同步不继承。
      const transport = sourceTransport(
        source.adapterKey,
        this.#http,
        this.#page,
        false,
        resources,
      );
      const context = {
        sourceId: source.id,
        companyId: source.companyId,
        requestId: String(runId),
        config: registered.config,
        signal,
        timeoutMs: source.syncPolicy.requestTimeoutMs,
        ...transport,
        cursor: source.cursor,
      };
      const scope = new FamilyScope(
        registered.adapter,
        policy?.allowedJobFamilies() ?? [],
        startedAt,
        registered.config,
      );
      for await (const event of scope.discover(context)) {
        if (signal.aborted) throw new SourceError('temporary', 'Sync was cancelled.');
        if (event.type === 'complete') {
          if (completion) throw new SourceError('parse_changed', 'Duplicate completion event.');
          completion = event;
          continue;
        }
        if (event.type !== 'job') continue;
        if (completion) throw new SourceError('parse_changed', 'Job event followed completion.');
        stats.discovered += 1;
        await this.#processJob({
          transport,
          source,
          runId,
          adapter: registered.adapter,
          config: registered.config,
          eventJob: event.job,
          scope,
          policy,
          details,
          signal,
          stats,
          onCommittedJob: (id) => {
            scorableJobIds.push(id);
            command.onCommittedJob?.(id);
          },
        });
        // 1、首条及每隔五秒保存已处理进度，避免逐条快速写放大与运行中零统计。
        const now = this.#clock.now();
        if (lastProgressAt === null || now - lastProgressAt >= 5_000) {
          this.#uow.run(({ sync }) => {
            sync.recordProgress(runId, immutableStats(stats));
          });
          lastProgressAt = now;
        }
      }
      if (!completion)
        throw new SourceError('parse_changed', 'Discovery ended without completion.');
    } catch (error) {
      runError = error;
    } finally {
      // 清理失败不能覆盖原始错误，也不能让本轮据此执行缺失下架。
      try {
        await resources.disposeAsync();
      } catch (cause) {
        runError ??= new SourceError('temporary', 'Browser session cleanup failed.', { cause });
      }
    }

    let coverage: SyncCoverage =
      completion?.coverage ?? (stats.discovered > 0 ? 'partial' : 'unknown');
    const cancelled = signal.aborted;
    if (runError || cancelled) coverage = stats.discovered > 0 ? 'partial' : 'unknown';
    const severeIsolationThreshold = Math.max(5, Math.ceil(stats.discovered * 0.05));
    const severeIsolation =
      stats.isolated > severeIsolationThreshold ||
      (stats.isolated > 0 && stats.isolated === stats.discovered);
    let status: 'succeeded' | 'partial' | 'failed' | 'cancelled';
    if (cancelled) status = 'cancelled';
    else if (runError && stats.discovered === 0) status = 'failed';
    else if (runError || coverage !== 'complete' || severeIsolation) status = 'partial';
    else status = 'succeeded';

    if (!runError && !cancelled) {
      try {
        assertStats(stats);
        if (completion?.discoveredCount !== stats.discovered)
          throw new SourceError('parse_changed', 'Discovery count does not match emitted jobs.');
      } catch (error) {
        runError = error;
        status = 'failed';
        coverage = 'partial';
      }
    }
    // 4、只有统计和覆盖证据同时有效才允许推断缺失。回滚后使用原始统计记录部分完成。
    const finish = (repositories: RepositorySet, finalStats: MutableSyncRunStats): JobSyncResult =>
      this.#finish({
        repositories,
        source,
        runId,
        stats: finalStats,
        details,
        completion,
        coverage,
        status,
        runError,
        scorableJobIds,
      });
    if (status === 'succeeded' && completion?.diagnostics?.absenceReliable === true) {
      try {
        return this.#uow.run((repositories) => {
          const finalStats = { ...stats };
          this.#processUnseen({ source, runId, stats: finalStats, repositories });
          signal.throwIfAborted();
          return finish(repositories, finalStats);
        });
      } catch (error) {
        runError = error;
        coverage = 'partial';
        status = signal.aborted ? 'cancelled' : 'partial';
      }
    }
    return this.#uow.run((repositories) => finish(repositories, stats));
  }

  /** 更新运行终态和来源连续失败计数，与缺失变更一起提交。 */
  #finish(input: {
    readonly details: DetailItems;
    readonly repositories: RepositorySet;
    readonly source: SyncSourceRecord;
    readonly runId: SyncRunId;
    readonly status: 'succeeded' | 'partial' | 'failed' | 'cancelled';
    readonly stats: MutableSyncRunStats;
    readonly completion: Extract<DiscoveryEvent, { type: 'complete' }> | null;
    readonly coverage: SyncCoverage;
    readonly runError: unknown;
    readonly scorableJobIds: readonly string[];
  }): JobSyncResult {
    const { source, runId, stats, completion, coverage, status, runError, scorableJobIds } = input;
    const cancelled = status === 'cancelled';
    let failures = source.consecutiveFailures;
    let health = source.healthStatus;
    if (status === 'succeeded') {
      failures = 0;
      health = 'healthy';
    } else if (status !== 'cancelled') {
      failures += 1;
      if (failures >= source.syncPolicy.unhealthyAfterFailures) health = 'unhealthy';
      else if (failures >= source.syncPolicy.degradedAfterFailures) health = 'degraded';
      else health = source.lastSuccessAt === null ? 'unknown' : 'healthy';
    }
    const completionDiagnostics = completion?.diagnostics ?? null;
    const errorCategory = cancelled
      ? 'cancelled'
      : isSourceError(runError)
        ? runError.category
        : runError
          ? 'internal'
          : coverage !== 'complete'
            ? completionDiagnostics?.retryable
              ? 'temporary'
              : 'partial_coverage'
            : stats.isolated > 0
              ? 'isolated_items'
              : null;
    const errorSummary = isSourceError(runError)
      ? runError.safeDiagnostic
      : runError
        ? 'Sync pipeline failed.'
        : coverage !== 'complete'
          ? (completionDiagnostics?.reason ?? 'Source list coverage was incomplete.')
          : stats.isolated > 0
            ? 'One or more jobs were isolated.'
            : null;
    // 5、收尾事务内复核来源当前许可。最后一个归属停用后保留已提交的列表，不再派发详情。
    const { sync, tasks } = input.repositories;
    if (!cancelled && input.details.size && !runError && sync.getSource(source.id)?.enabled) {
      const payload = { sourceId: source.id, runId, items: [...input.details.values()] };
      const concurrencyKey = detailConcurrencyKey(payload);
      const now = this.#clock.now();
      const result = tasks.enqueue({
        id: parseId(this.#ids.generate(), 'Task'),
        taskType: 'source.job-detail',
        payload,
        priority: 0,
        idempotencyKey: `source.job-detail:${runId}:${concurrencyKey}`,
        concurrencyKey,
        availableAt: now,
        createdAt: now,
      });
      if (result.kind === 'enqueued') stats.followupEnqueued = 1;
    }
    const finalStats = immutableStats(stats);
    const finished = sync.finishRun({
      runId,
      sourceId: source.id,
      status,
      coverage,
      cursorOut: status === 'succeeded' && completion ? completion.cursor : null,
      stats: finalStats,
      errorCategory,
      errorSummary,
      finishedAt: this.#clock.now(),
      sourceHealth: health,
      consecutiveFailures: failures,
      coverageEvidence: completionDiagnostics
        ? {
            ...completionDiagnostics,
            absenceReliable:
              status === 'succeeded' && completionDiagnostics.absenceReliable === true,
          }
        : {
            absenceReliable: false,
            expectedCount: null,
            discoveredCount: stats.discovered,
            fetchedPages: completion?.pages ?? 0,
            reason: runError ? 'pipeline_error' : null,
            retryable:
              isSourceError(runError) && ['temporary', 'rate_limited'].includes(runError.category),
          },
    });
    if (!finished) throw new Error('Sync run could not be finalized.');
    sync.cleanupSeen(runId);
    // 运行已提交；新增/修订职位交由同步任务的评分阶段（阶段 B）在事务外消费。
    return {
      kind: 'completed',
      runId,
      status,
      coverage,
      stats: finalStats,
      errorCategory,
      errorSummary,
      scorableJobIds: [...new Set(scorableJobIds)],
      ...(runError ? { failureCause: runError } : {}),
    };
  }
}
