import { z } from 'zod';
import { platformCommandSchema, type PlatformCommand } from '../contracts/commands.js';
import { setTimeout as delay } from 'node:timers/promises';
import {
  PlatformCompanyIdentityUnavailable,
  PlatformError,
  PlatformJobParseError,
  PlatformJobPaused,
  PlatformTargetSelectionRequired,
  platformProviderKeys,
  platformSessionPageLimit,
  type PlatformCandidate,
  type PlatformDetailEvidence,
  type PlatformJobDetail,
  type PlatformListJob,
  type PlatformBatch,
  type PlatformSession,
  type PlatformSessionProvider,
  type PlatformProviderKey,
} from '@jobhunter/recruitment/platform-contracts';
import type { TaskHandler, TaskLogger } from '@jobhunter/common/tasks';
import { TaskExecutionError } from '@jobhunter/common/tasks';
import type {
  PlatformListFilters,
  PlatformProfileSearchPlanProvider,
} from '../../contracts/profile-search.js';
import { platformFilterReason } from './platform-list-filter.js';
import { PlatformTelemetry } from './platform-telemetry.js';
import type { PlatformRowPosition } from './platform-job-log.js';
import { measurePlatformStorage, recordPlatformTiming } from './platform-metrics.js';
import { observePlatformRequests, observePlatformWindows } from './platform-requests.js';
import {
  checkpointMatches,
  platformScopeHash,
  type PlatformCheckpoint,
} from './platform-checkpoint.js';
import { connectPlatformProfileSearch, releasePlatformSession } from './platform-profile-search.js';
import {
  beginPlatformOperation,
  clearPlatformResponse,
  logFailedPlatformResponse,
  withPlatformResponseDiagnostics,
  type PlatformResponseDiagnostic,
} from './response-diagnostics.js';
import {
  platformProgressSchema,
  platformFailure,
  type PlatformProgress,
} from '@jobhunter/recruitment/platform-application/platform-progress';

// 旧客户端仍可通过 BOSS 命名的入口读取同一份命令与结果。
export { platformResultSchema as bossResultSchema, type PlatformResult as BossResult };
export {
  platformCommandPayloadSchema as bossCommandSchema,
  type PlatformCommand,
  type PlatformCommand as BossCommand,
} from '../contracts/commands.js';

/** 对外结果经过白名单校验，禁止将连接上下文混入任务结果。 */
export const platformResultSchema = z
  .object({
    generation: z.number().int().positive(),
    status: z.enum(['connected', 'available', 'disconnected', 'saved', 'selection_required']),
    targets: z
      .array(
        z.object({ id: z.string().regex(/^[\w-]{1,128}$/), label: z.string().max(100) }).strict(),
      )
      .max(30)
      .optional(),
    hasMore: z.boolean().optional(),
    capacityReached: z.boolean().optional(),
    skippedMissingCompanyId: z.number().int().nonnegative().optional(),
    jobId: z.string().optional(),
    savedCount: z.number().int().nonnegative().optional(),
    searchKeywords: z.array(z.string().min(1).max(200)).optional(),
    searchBatches: z
      .array(
        z
          .object({
            keyword: z.string().min(1).max(200),
            count: z.number().int().nonnegative(),
            hasMore: z.boolean(),
          })
          .strict(),
      )
      .optional(),
    progress: platformProgressSchema.optional(),
    resumedFromTaskId: z.uuid().optional(),
    candidates: z
      .array(
        z
          .object({
            externalJobId: z.string(),
            externalCompanyId: z.string(),
            title: z.string(),
            company: z.string(),
            city: z.string(),
            salary: z.string(),
            experience: z.string(),
            education: z.string(),
            sourceUrl: z.url(),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();
export type PlatformResult = z.infer<typeof platformResultSchema>;

/** 平台持久化端口负责代次及取消的事务内复核，并复用正式职位模型。 */
export interface PlatformRepository {
  /** 只读取同平台最新一次失败或取消的资料获取任务。 */
  readCheckpoint?(sourceTaskId: string, currentTaskId: string): PlatformCheckpoint | null;
  /** 仅为当前运行任务记录脱敏进度，取消时仍可保存已提交统计。 */
  recordProgress(taskId: string, generation: number, progress: PlatformProgress, now: number): void;
  reset(now: number): number;
  generation(): number | null;
  setStatus(
    generation: number,
    status:
      | 'connected'
      | 'available'
      | 'disconnected'
      | 'unavailable'
      | 'access_blocked'
      | 'rate_limited',
    now: number,
  ): void;
  /** 命中时在同一事务内记录观察和任务计数，失效证据不能再次命中。 */
  reuseDetail?(
    candidate: PlatformCandidate,
    evidence: PlatformDetailEvidence,
    generation: number,
    taskId: string,
    now: number,
  ): boolean | { externalCompanyId: string };
  /** 单条强制读取前使上次证据失效。 */
  invalidateDetail?(externalJobId: string, generation: number, taskId: string, now: number): void;
  save(
    detail: PlatformJobDetail,
    generation: number,
    taskId: string,
    now: number,
    candidate?: PlatformCandidate,
    evidence?: PlatformDetailEvidence,
  ): string;
}

/** 只在内存记录已确认的身份，不保留列表正文、URL 或浏览器上下文。 */
interface SavedIdentity {
  company: string;
  internalId: string | undefined;
}

/** 单平台浏览服务；每实例独占会话，私有上下文从不进入持久任务。 */
export class PlatformBrowsingService {
  #session: PlatformSession | null = null;
  #generation: number | null = null;
  #busy = false;
  #sessionEpoch = 0;
  #failed = false;
  #disconnected = false;
  #profileScope: string | null = null;
  /** 已结束的正常轮次仅保留可复核的位置，不能持有上一轮页面及认证上下文。 */
  #continuation: { position: PlatformCheckpoint; saved: Map<string, SavedIdentity> } | null = null;
  #keywordBatches: number[] = [];
  #endedKeywords = new Set<string>();
  #searchKeywords: readonly string[] = [];
  #filters: PlatformListFilters | undefined;
  /** 手动恢复仍沿用原候选对象。弱引用在候选释放后不保留职位数据。 */
  readonly #positions = new WeakMap<PlatformListJob, PlatformRowPosition>();
  #unsubscribe: (() => void) | undefined;
  #pending: {
    taskId: string;
    batch: PlatformBatch;
    processed: number;
    expiresAt: number;
    resumes: number;
  } | null = null;
  public constructor(
    private readonly provider: PlatformSessionProvider,
    private readonly repository: PlatformRepository,
    private readonly now: () => number = Date.now,
    private readonly profiles?: PlatformProfileSearchPlanProvider,
    private readonly batchesPerRun = 1,
    private readonly batchIntervalMs = 0,
    private readonly activation: () => { enabled: boolean; epoch: number } = () => ({
      enabled: true,
      epoch: 0,
    }),
    private readonly providerKey: PlatformProviderKey = 'boss',
  ) {}

  /** 将页面租约从当前服务摘除，先撤销监听，避免关窗事件覆盖任务终态。 */
  #takeSession(): PlatformSession | null {
    const session = this.#session;
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
    this.#session = null;
    this.#disconnected = false;
    this.#profileScope = null;
    this.#keywordBatches = [];
    this.#endedKeywords.clear();
    this.#searchKeywords = [];
    this.#filters = undefined;
    this.#pending = null;
    return session;
  }

  /** Worker 停止或显式重连时同时清除分页位置。 */
  public close(): void {
    this.#takeSession()?.disconnect();
    if (this.#generation !== null)
      this.repository.setStatus(this.#generation, 'disconnected', this.now());
    this.#generation = null;
    this.#failed = false;
    this.#continuation = null;
  }

  /** 调度宿主启动时废弃上一宿主持有的游标与持久状态。 */
  public initialize(): void {
    this.close();
    this.repository.reset(this.now());
  }

  /** 异步 CDP 回调可在任一 await 期间改变状态，不能依赖调用前的类型收窄。 */
  #connectionFailed(): boolean {
    return this.#failed;
  }

  /** 执行一次用户动作，网络结束后再次检查取消与连接代次。 */
  public async execute(
    command: PlatformCommand,
    taskId: string,
    signal: AbortSignal,
    logger?: TaskLogger,
  ): Promise<PlatformResult> {
    const progress: PlatformProgress = {
      stage: 'list',
      total: null,
      processed: 0,
      saved: 0,
      skipped: 0,
      failure: null,
    };
    let lastSentAt: number | undefined;
    const telemetry = new PlatformTelemetry(
      logger,
      taskId,
      this.providerKey,
      command,
      this.batchesPerRun,
      progress,
      this.#positions,
    );
    // 1、只计入本动作实际发起的请求，等待和重用不产生事件。失败前也应保留当次计数。
    return observePlatformRequests(
      (kind) => {
        const now = this.now();
        progress.requests ??= { list: 0, detail: 0, navigation: 0 };
        progress.requests[kind] += 1;
        const { list, detail, navigation } = progress.requests;
        beginPlatformOperation(
          kind === 'navigation' ? 'connect' : kind,
          progress.batchNumber,
          list + detail + navigation,
        );
        if (lastSentAt !== undefined && now >= lastSentAt)
          progress.requests.lastIntervalMs = now - lastSentAt;
        else delete progress.requests.lastIntervalMs;
        lastSentAt = now;
        const generation = this.#generation;
        if (generation !== null)
          measurePlatformStorage(() => {
            this.repository.recordProgress(taskId, generation, progress, now);
          });
      },
      () =>
        telemetry.run(signal, () => this.#execute(command, taskId, signal, progress, telemetry)),
    );
  }

  /** 在当前动作的请求统计范围内检查连接，串行处理完整批次。 */
  async #execute(
    command: PlatformCommand,
    taskId: string,
    signal: AbortSignal,
    progress: PlatformProgress,
    telemetry: PlatformTelemetry,
  ): Promise<PlatformResult> {
    if (this.#busy) throw new PlatformError('session_unavailable');
    const permit = this.activation();
    if ((this.#session || this.#continuation) && this.#sessionEpoch !== permit.epoch) this.close();
    if (!permit.enabled && command.action !== 'disconnect')
      throw new PlatformError('session_unavailable', null, 'extension_disabled');
    // 0、先验证任务引用和资料范围。无效恢复不得关闭已有会话或访问官网。
    const resumeFromTaskId = command.action === 'acquire' ? command.resumeFromTaskId : undefined;
    const resumePlan = resumeFromTaskId ? this.profiles?.plan() : undefined;
    const checkpoint = resumeFromTaskId
      ? this.repository.readCheckpoint?.(resumeFromTaskId, taskId)
      : null;
    if (resumeFromTaskId) {
      if (
        command.action !== 'acquire' ||
        !command.profileSearch ||
        !command.reconnect ||
        command.search ||
        command.targetId ||
        command.generation !== this.repository.generation() ||
        !checkpoint ||
        !resumePlan ||
        !checkpointMatches(checkpoint, resumePlan, this.batchesPerRun, this.now(), this.providerKey)
      )
        throw new PlatformError('session_unavailable', null, 'resume_expired');
      progress.checkpoint = checkpoint;
      progress.replayedBatches = 0;
    }
    // 旧客户端动作不得销毁当前有效连接。
    if (
      command.action !== 'connect' &&
      !(command.action === 'acquire' && command.reconnect) &&
      this.repository.generation() !== command.generation
    )
      throw new PlatformError('session_unavailable');
    // 0、显式重试可替换冻结会话；旧任务不得关闭随后建立的健康连接。
    if (command.action === 'acquire' && command.reconnect) {
      if (
        this.#session &&
        !this.#failed &&
        this.#generation !== null &&
        (command.generation !== this.#generation ||
          this.repository.generation() !== this.#generation)
      )
        throw new PlatformError('session_unavailable');
      this.close();
    }
    if (
      this.#failed &&
      (command.action === 'next' || command.action === 'detail' || command.action === 'acquire')
    )
      throw new PlatformError('session_unavailable');
    // 0.a、日常动作复用现存会话，不允许选页参数悄悄替换正在使用的账号。
    if (command.action === 'acquire' && this.#session && (command.targetId || command.search))
      throw new PlatformError('session_unavailable');
    const profileAcquisition = command.action === 'acquire' && command.profileSearch;
    const acquire = command.action === 'acquire';
    const previous =
      command.action === 'acquire' && profileAcquisition && command.generation === this.#generation
        ? this.#continuation
        : null;
    let continuation: PlatformCheckpoint | null = null;
    let terminalError: unknown;
    if (command.action === 'acquire') {
      command =
        this.#session && this.#generation !== null
          ? { action: 'next', generation: this.#generation }
          : {
              action: 'connect',
              ...(command.targetId ? { targetId: command.targetId } : {}),
              ...(command.search ? { search: command.search } : {}),
              ...(command.profileSearch ? { profileSearch: true as const } : {}),
            };
    }
    // 0、恢复只消费原失败任务的当前内存工作集；错误引用不改变现有状态。
    if (
      command.action === 'resume' &&
      (!this.#failed ||
        !this.#pending ||
        this.#pending.taskId !== command.sourceTaskId ||
        this.#pending.resumes >= 5 ||
        this.now() >= this.#pending.expiresAt ||
        !this.#session?.resume)
    )
      throw new PlatformError('session_unavailable');
    this.#busy = true;
    if (command.action === 'connect' || command.action === 'detail')
      progress.stage = command.action;
    /** 每次快照只写当前任务；正式职位保存与已入库计数由仓储共同提交。 */
    const report = (): void => {
      const generation = this.#generation;
      if (generation !== null)
        measurePlatformStorage(() => {
          this.repository.recordProgress(taskId, generation, progress, this.now());
        });
    };
    try {
      signal.throwIfAborted();
      // 0.b、旧推荐连接不能被日常搜索复用；在进度边界内拒绝，提供明确重连提示。
      if (profileAcquisition && this.#session && !this.#profileScope)
        throw new PlatformError('session_unavailable', null, 'query_changed');
      // 1、连接总是新代次，旧游标不能用于另一个账号或重启后的进程。
      if (command.action === 'connect') {
        this.close();
        const generation = this.repository.reset(this.now());
        this.#generation = generation;
        report();
        if (command.profileSearch && command.search)
          throw new PlatformError('session_unavailable', null, 'query_changed');
        const plan = command.profileSearch ? (resumePlan ?? this.profiles?.plan()) : null;
        if (command.profileSearch && !plan)
          throw new PlatformError('session_unavailable', null, 'profile_required');
        if (
          previous &&
          plan &&
          checkpointMatches(
            previous.position,
            plan,
            this.batchesPerRun,
            this.now(),
            this.providerKey,
          )
        ) {
          continuation = { ...previous.position, startedAt: this.now() };
          progress.checkpoint = continuation;
          progress.replayedBatches = 0;
          report();
        }
        beginPlatformOperation('connect');
        const session = plan
          ? await connectPlatformProfileSearch(this.provider, plan, command, signal)
          : await this.provider.connect(command, signal);
        clearPlatformResponse();
        if (signal.aborted || this.repository.generation() !== generation) {
          await releasePlatformSession(session);
          throw new PlatformError('session_unavailable');
        }
        if (this.activation().epoch !== permit.epoch) {
          await releasePlatformSession(session);
          throw new PlatformError('session_unavailable', null, 'extension_disabled');
        }
        this.#session = session;
        this.#sessionEpoch = permit.epoch;
        this.#profileScope = plan ? platformScopeHash(plan) : null;
        this.#keywordBatches = plan?.keywords.map(() => 0) ?? [];
        this.#searchKeywords = plan?.keywords ?? [];
        this.#filters = plan?.filters;
        this.repository.setStatus(generation, 'connected', this.now());
        // 1.a、只响应当前会话的本地断线事件，不探活、不重连；订阅处理断线竞争。
        this.#unsubscribe = session.onDisconnected?.(() => {
          if (
            this.#session !== session ||
            this.#generation !== generation ||
            this.repository.generation() !== generation
          )
            return;
          this.#failed = true;
          this.#disconnected = true;
          this.#pending = null;
          this.repository.setStatus(generation, 'unavailable', this.now());
        });
        if (this.#failed) throw new PlatformError('session_unavailable');
        if (!acquire)
          return {
            generation,
            status: 'connected',
            ...(progress.requests ? { progress: { ...progress, stage: 'complete' as const } } : {}),
            ...(plan ? { searchKeywords: [...plan.keywords] } : {}),
          };
        // 1.b、连接和获取属于同一显式任务；不依赖页面轮询追加 next。
        command = { action: 'next', generation };
        progress.stage = 'list';
      }
      const generation = command.generation;
      if (this.repository.generation() !== generation)
        throw new PlatformError('session_unavailable');
      if (command.action === 'disconnect') {
        this.close();
        const next = this.repository.reset(this.now());
        this.repository.setStatus(next, 'disconnected', this.now());
        return { generation: next, status: 'disconnected' };
      }
      if (
        !this.#session ||
        this.#generation !== generation ||
        (this.#failed && command.action !== 'resume')
      )
        throw new PlatformError('session_unavailable');
      // 2、按动作处理批次或单条详情；批次串行补齐正文，失败时已提交职位不回滚。
      if (command.action === 'detail') {
        progress.currentExternalJobId = command.externalJobId;
        progress.detailStartedAt = this.now();
        report();
        beginPlatformOperation('detail');
        this.repository.invalidateDetail?.(command.externalJobId, generation, taskId, this.now());
        const detail = await this.#session.readDetail(command.externalJobId, signal);
        clearPlatformResponse();
        signal.throwIfAborted();
        if (this.#connectionFailed() || this.repository.generation() !== generation)
          throw new PlatformError('session_unavailable');
        const jobId = measurePlatformStorage(() =>
          this.repository.save(detail, generation, taskId, this.now()),
        );
        progress.stage = 'complete';
        progress.total = 1;
        progress.saved = 1;
        progress.processed = 1;
        delete progress.currentExternalJobId;
        delete progress.detailStartedAt;
        return {
          generation,
          status: 'saved',
          jobId,
          ...(progress.requests ? { progress } : {}),
        };
      }
      const saved = new Map<string, SavedIdentity>();
      const keywordTotals = new Map<string, NonNullable<PlatformResult['searchBatches']>[number]>();
      // 2.a、记录本轮在现有会话中的起点。恢复时新会话需要按自然顺序复核此前的列表。
      if (acquire && this.#profileScope && !progress.checkpoint) {
        progress.checkpoint = {
          scopeHash: this.#profileScope,
          startedAt: this.now(),
          batchOffset: Math.max(0, ...this.#keywordBatches),
          batchLimit: this.batchesPerRun,
          completedBatches: 0,
          keywordBatches: [...this.#keywordBatches],
        };
      }
      const offset = checkpoint?.batchOffset ?? continuation?.batchOffset ?? 0;
      const replayThrough = offset + (checkpoint?.completedBatches ?? 0);
      for (let page = 1; ; page++) {
        const batchNumber = page - offset;
        const advancing = !!continuation && page <= offset;
        telemetry.begin(page, page <= replayThrough);
        const processedBeforeBatch = progress.processed;
        progress.stage = 'list';
        if (acquire) {
          progress.batchNumber = Math.max(1, batchNumber);
          progress.batchLimit = this.batchesPerRun;
        }
        report();
        signal.throwIfAborted();
        // 只在批次边界结束停用，当前批已经保存的职位仍可查询。
        if (this.activation().epoch !== permit.epoch)
          throw new PlatformError('session_unavailable', null, 'extension_disabled');
        if (
          this.repository.generation() !== generation ||
          (command.action === 'next' && this.#connectionFailed())
        )
          throw new PlatformError('session_unavailable');
        if (
          command.action === 'next' &&
          this.#profileScope &&
          (!this.profiles || platformScopeHash(this.profiles.plan()) !== this.#profileScope)
        )
          throw new PlatformError('session_unavailable', null, 'query_changed');
        let result: PlatformBatch;
        let received: number | undefined;
        let excluded = 0;
        switch (command.action) {
          case 'resume': {
            const pending = this.#pending;
            if (!pending || !this.#session.resume) throw new PlatformError('session_unavailable');
            // 2.a、先验证官网正常更新的上下文；通过前绝不再次请求原失败详情。
            await this.#session.resume(signal);
            signal.throwIfAborted();
            if (this.#pending !== pending || this.repository.generation() !== generation)
              throw new PlatformError('session_unavailable');
            if (this.now() >= pending.expiresAt)
              throw new PlatformError('session_unavailable', null, 'resume_expired');
            this.#failed = false;
            result = {
              candidates: pending.batch.candidates.slice(pending.processed),
              hasMore: pending.batch.hasMore,
              ...(pending.batch.capacityReached ? { capacityReached: true } : {}),
            };
            // 2.a.i、只保留剩余候选并绑定本次任务；原期限不因恢复延长。
            this.#pending = {
              taskId,
              batch: result,
              processed: 0,
              expiresAt: pending.expiresAt,
              resumes: pending.resumes + 1,
            };
            break;
          }
          case 'next':
            beginPlatformOperation('list', progress.batchNumber);
            result = await this.#session.readNext(signal, telemetry.observeRow);
            clearPlatformResponse();
            // 单条选中职位等不含排除项的会话可以直接使用原返回顺序。
            for (const [index, candidate] of result.candidates.entries()) {
              if (!this.#positions.has(candidate)) telemetry.observeRow(candidate, index + 1);
            }
            excluded = result.skippedMissingCompanyId ?? 0;
            received = result.receivedCount ?? result.candidates.length + excluded;
            // 2.b、重读时按身份跳过已入库项。重排到旧页的新职位仍需处理。
            if (saved.size || continuation) {
              result = {
                ...result,
                ...(advancing ? { skippedMissingCompanyId: 0 } : {}),
                candidates: result.candidates.filter((candidate) => {
                  const id = candidate.externalJobId;
                  const known = saved.get(id) ?? (continuation && previous?.saved.get(id));
                  if (!known) return true;
                  const internalId = this.#session?.detailEvidence?.(id).internalId;
                  if (
                    (candidate.externalCompanyId &&
                      known.company &&
                      candidate.externalCompanyId !== known.company) ||
                    (internalId && known.internalId && internalId !== known.internalId)
                  )
                    throw new PlatformError('parse_changed', null, 'duplicate_identity');
                  saved.set(id, {
                    company: known.company || candidate.externalCompanyId,
                    internalId: known.internalId ?? internalId,
                  });
                  telemetry.listSkipped(candidate, 'duplicate');
                  this.#session?.discardDetail?.(id);
                  return false;
                }),
              };
            }
            this.#pending = this.#session.resume
              ? {
                  taskId,
                  batch: result,
                  processed: 0,
                  expiresAt: this.now() + 600_000,
                  resumes: 0,
                }
              : null;
            break;
        }
        signal.throwIfAborted();
        if (this.#connectionFailed() || this.repository.generation() !== generation)
          throw new PlatformError('session_unavailable');
        await telemetry.rows(
          received ?? result.candidates.length,
          result.candidates.length + excluded,
        );
        signal.throwIfAborted();
        if (this.#connectionFailed() || this.repository.generation() !== generation)
          throw new PlatformError('session_unavailable');
        progress.total = processedBeforeBatch + result.candidates.length;
        progress.skipped += result.skippedMissingCompanyId ?? 0;
        if (result.skippedMissingCompanyId) progress.lastSkipReason = 'missing_company';
        if (this.#pending) progress.resumeCount = this.#pending.resumes;
        for (const part of advancing ? [] : (result.searchBatches ?? [])) {
          keywordTotals.set(part.keyword, {
            ...part,
            count: (keywordTotals.get(part.keyword)?.count ?? 0) + part.count,
          });
        }
        report();
        candidates: for (const candidate of result.candidates) {
          // 2.a、网络前后复核取消和代次，旧会话不得继续请求或提交。
          signal.throwIfAborted();
          if (this.#connectionFailed() || this.repository.generation() !== generation)
            throw new PlatformError('session_unavailable');
          // 2.a.i、资料硬条件先于缓存和详情。排除只完成本条处理，不刷新历史职位。
          const reason = platformFilterReason(candidate, this.#filters);
          if (reason) {
            progress.processed += 1;
            progress.filtered = (progress.filtered ?? 0) + 1;
            progress.filterCounts ??= {};
            progress.filterCounts[reason] = (progress.filterCounts[reason] ?? 0) + 1;
            progress.lastSkipReason = reason;
            if (this.#pending) this.#pending.processed = progress.processed - processedBeforeBatch;
            this.#session.discardDetail?.(candidate.externalJobId);
            await telemetry.skipped(candidate, 'filter', reason);
            continue;
          }
          // 2.a.ii、复用与真实保存都计入本轮观察，命中后释放页面候选才能继续翻页。
          const evidence = this.#session.detailEvidence?.(candidate.externalJobId) ?? {};
          const reused =
            !evidence.inline &&
            measurePlatformStorage(() =>
              this.repository.reuseDetail?.(candidate, evidence, generation, taskId, this.now()),
            );
          if (reused) {
            saved.set(candidate.externalJobId, {
              company:
                typeof reused === 'object' ? reused.externalCompanyId : candidate.externalCompanyId,
              internalId: evidence.internalId,
            });
            progress.processed += 1;
            progress.saved += 1;
            progress.reused = (progress.reused ?? 0) + 1;
            if (this.#pending) this.#pending.processed = progress.processed - processedBeforeBatch;
            this.#session.discardDetail?.(candidate.externalJobId);
            continue;
          }
          progress.stage = 'detail';
          // 2.a.i、外部请求前保存稳定身份，失败后可准确定位，不持久化私有访问参数。
          progress.currentExternalJobId = candidate.externalJobId;
          progress.detailStartedAt = this.now();
          report();
          let detail: PlatformJobDetail;
          for (;;) {
            try {
              beginPlatformOperation('detail', progress.batchNumber);
              detail = await this.#session.readDetail(candidate.externalJobId, signal);
              clearPlatformResponse();
              break;
            } catch (error) {
              if (
                error instanceof PlatformJobParseError ||
                error instanceof PlatformJobPaused ||
                error instanceof PlatformCompanyIdentityUnavailable
              ) {
                // 2.a.ii、仅隔离插件明确标记且会话可继续的异常，访问限制和身份冲突仍终止本轮。
                if (error instanceof PlatformJobParseError) await logFailedPlatformResponse(error);
                clearPlatformResponse();
                signal.throwIfAborted();
                if (this.#connectionFailed() || this.repository.generation() !== generation)
                  throw new PlatformError('session_unavailable');
                progress.processed += 1;
                if (error instanceof PlatformJobParseError) {
                  await telemetry.skipped(candidate, 'detail', error.reason);
                  progress.lastSkipReason = error.reason;
                  progress.skippedParse = {
                    count: (progress.skippedParse?.count ?? 0) + 1,
                    externalJobId: candidate.externalJobId,
                    reason: error.reason,
                  };
                } else if (error instanceof PlatformJobPaused) {
                  await telemetry.skipped(candidate, 'detail', 'job_paused');
                  progress.skippedPaused = (progress.skippedPaused ?? 0) + 1;
                  progress.lastSkipReason = 'job_paused';
                } else {
                  await telemetry.skipped(
                    candidate,
                    'detail',
                    'detail_company_identity_unavailable',
                  );
                  progress.skipped += 1;
                  progress.lastSkipReason = 'missing_company';
                }
                delete progress.currentExternalJobId;
                delete progress.detailStartedAt;
                if (this.#pending)
                  this.#pending.processed = progress.processed - processedBeforeBatch;
                report();
                continue candidates;
              }
              // 2.a.iii、仅插件明确保留了恢复上下文的详情可继续原批次。
              const pending = this.#pending;
              if (
                !(error instanceof PlatformError) ||
                error.category === 'rate_limited' ||
                error.reason === 'verification_required' ||
                (acquire && error.category === 'access_blocked') ||
                error.recovery !== 'check_context' ||
                !pending ||
                !this.#session.resume ||
                signal.aborted ||
                this.#connectionFailed() ||
                this.repository.generation() !== generation ||
                pending.resumes >= 5 ||
                this.now() >= pending.expiresAt
              )
                throw error;
              try {
                progress.recovery = {
                  state: 'checking_context',
                  checks: progress.recovery?.checks ?? 0,
                };
                report();
                await this.#session.resume(signal, {
                  waitForChange: true,
                  onContextCheck: (state) => {
                    // 2.a.iv、观察状态与恢复次数分开；换代后不能继续更新或发送请求。
                    signal.throwIfAborted();
                    if (
                      this.#connectionFailed() ||
                      this.#pending !== pending ||
                      this.repository.generation() !== generation
                    )
                      throw new PlatformError('session_unavailable');
                    progress.recovery = {
                      state: state === 'updated' ? 'resumed' : 'waiting_context',
                      checks: (progress.recovery?.checks ?? 0) + 1,
                    };
                    report();
                  },
                });
              } catch (recoveryError) {
                // 2.a.v、保留原请求的脱敏摘要，恢复原因单独追加，不吞掉诊断现场。
                if (
                  recoveryError instanceof PlatformError &&
                  recoveryError.reason === 'context_unchanged'
                ) {
                  const blocked = new PlatformError(
                    error.category,
                    error.businessCode,
                    'context_unchanged',
                    error.evidence,
                    error.recovery,
                  );
                  blocked.message = `${error.message} [recovery=context_unchanged]`;
                  throw blocked;
                }
                if (recoveryError instanceof PlatformError)
                  recoveryError.message = `${error.message} [recovery=${platformFailure(recoveryError, false).reason ?? 'unknown'}]`;
                throw recoveryError;
              }
              signal.throwIfAborted();
              if (
                this.#connectionFailed() ||
                this.#pending !== pending ||
                this.repository.generation() !== generation
              )
                throw new PlatformError('session_unavailable');
              if (this.now() >= pending.expiresAt)
                throw new PlatformError('session_unavailable', null, 'resume_expired');
              // 2.a.vi、自动和显式恢复共用预算；不重置期限、不重抓已提交详情。
              pending.resumes += 1;
              progress.resumeCount = pending.resumes;
              progress.recovery = { state: 'resumed', checks: progress.recovery.checks };
              report();
            }
          }
          signal.throwIfAborted();
          if (this.#connectionFailed() || this.repository.generation() !== generation)
            throw new PlatformError('session_unavailable');
          progress.stage = 'save';
          // 2.b、同步事务已经推进本条计数，无需先写一次临时状态。异常路径仍报告保存阶段。
          measurePlatformStorage(() =>
            this.repository.save(detail, generation, taskId, this.now(), candidate, evidence),
          );
          saved.set(detail.externalJobId, {
            company: detail.externalCompanyId,
            internalId: evidence.internalId,
          });
          progress.processed += 1;
          progress.saved += 1;
          delete progress.currentExternalJobId;
          delete progress.detailStartedAt;
          if (this.#pending) this.#pending.processed = progress.processed - processedBeforeBatch;
        }
        // 2.c、末项被跳过时日志通道也可能让出执行权，取消或失效后不能推进游标。
        signal.throwIfAborted();
        if (this.#connectionFailed() || this.repository.generation() !== generation)
          throw new PlatformError('session_unavailable');
        this.#pending = null;
        // 2.c.i、仅整批完成后推进各词游标。已到末页的词在后续批次没有新页。
        result.searchBatches?.forEach((part, index) => {
          if (this.#endedKeywords.has(part.keyword)) return;
          this.#keywordBatches[index] = (this.#keywordBatches[index] ?? 0) + 1;
          if (!part.hasMore) this.#endedKeywords.add(part.keyword);
        });
        if (page <= replayThrough) progress.replayedBatches = page;
        if (progress.checkpoint && page >= replayThrough) {
          progress.checkpoint = {
            ...progress.checkpoint,
            completedBatches: batchNumber,
            keywordBatches: [...this.#keywordBatches],
          };
        }
        // 2.d、当前会话容量独立于官网末页，不能生成无法到达的续采位置。
        const capacityReached =
          result.hasMore &&
          (result.capacityReached === true ||
            (this.providerKey !== 'liepin' && page >= platformSessionPageLimit));
        telemetry.completed(result.hasMore, capacityReached);
        if (
          acquire &&
          result.hasMore &&
          !capacityReached &&
          batchNumber < this.batchesPerRun &&
          this.activation().epoch === permit.epoch
        ) {
          report();
          if (this.batchIntervalMs > 0) {
            const start = performance.now();
            try {
              await delay(this.batchIntervalMs, undefined, { signal });
            } finally {
              recordPlatformTiming('pacingMs', performance.now() - start);
            }
          }
          if (this.activation().epoch === permit.epoch) continue;
        }
        progress.stage = 'complete';
        if (result.hasMore && !capacityReached && progress.checkpoint) {
          this.#continuation = {
            position: {
              ...progress.checkpoint,
              batchOffset: Math.max(...progress.checkpoint.keywordBatches),
              completedBatches: 0,
            },
            saved,
          };
        }
        delete progress.checkpoint;
        report();
        if (!acquire) this.repository.setStatus(generation, 'available', this.now());
        return {
          generation,
          status: 'available',
          hasMore: result.hasMore,
          ...(capacityReached ? { capacityReached: true } : {}),
          savedCount: progress.saved,
          progress,
          ...(this.#searchKeywords.length > 0 ? { searchKeywords: [...this.#searchKeywords] } : {}),
          ...(result.searchBatches ? { searchBatches: [...keywordTotals.values()] } : {}),
          candidates: [...result.candidates],
          skippedMissingCompanyId: progress.skipped || result.skippedMissingCompanyId,
          ...(command.action === 'resume' ? { resumedFromTaskId: command.sourceTaskId } : {}),
          ...(resumeFromTaskId ? { resumedFromTaskId: resumeFromTaskId } : {}),
        };
      }
    } catch (cause) {
      // 3、租约确认已断开时补齐缺失的诊断原因。保留原异常和已有的业务分类。
      const error =
        this.#disconnected &&
        cause instanceof PlatformError &&
        cause.category === 'session_unavailable' &&
        !cause.reason
          ? Object.assign(new PlatformError('session_unavailable', null, 'browser_disconnected'), {
              cause,
            })
          : cause;
      terminalError = error;
      // 3.a、选择页是无凭据的中间结果；用户确认之前不读 Cookie 或职位。
      if (
        error instanceof PlatformTargetSelectionRequired &&
        this.#generation !== null &&
        !signal.aborted
      ) {
        this.repository.setStatus(this.#generation, 'unavailable', this.now());
        return {
          generation: this.#generation,
          status: 'selection_required',
          targets: [...error.targets],
        };
      }
      // 4、仅插件标记的详情或原恢复检查的未更新上下文保留待办。
      if (
        signal.aborted ||
        this.repository.generation() !== this.#generation ||
        (this.#pending !== null && this.now() >= this.#pending.expiresAt) ||
        !(error instanceof PlatformError) ||
        !(
          ((command.action === 'next' || command.action === 'resume') &&
            progress.stage === 'detail' &&
            error.recovery === 'check_context' &&
            this.#pending !== null &&
            this.#pending.resumes < 5) ||
          (command.action === 'resume' &&
            progress.stage === 'list' &&
            error.reason === 'context_unchanged')
        )
      )
        this.#pending = null;
      // 4、先冻结内存会话；即使进度写入遇到数据库异常，也不能继续采集。
      progress.failure = platformFailure(error, signal.aborted);
      this.#failed =
        this.#session !== null ||
        progress.failure.category === 'access_blocked' ||
        progress.failure.category === 'rate_limited';
      report();
      // 4.a、窗口释放后仍保留验证、限流和其他失败诊断，禁止自动重连。
      if (this.#generation !== null) {
        let status: 'access_blocked' | 'rate_limited' | 'unavailable';
        switch (error instanceof PlatformError ? error.category : null) {
          case 'access_blocked':
            status = 'access_blocked';
            break;
          case 'rate_limited':
            status = 'rate_limited';
            break;
          default:
            status = 'unavailable';
        }
        this.repository.setStatus(this.#generation, status, this.now());
      }
      throw error;
    } finally {
      try {
        // 5、日常获取只在整轮结束时释放页面。独立调试动作仍由显式断开收尾。
        if (acquire) {
          const session = this.#takeSession();
          if (session) await releasePlatformSession(session, terminalError);
          if (progress.stage === 'complete' && !progress.failure && this.#generation !== null)
            this.repository.setStatus(this.#generation, 'disconnected', this.now());
          else this.#continuation = null;
        }
      } finally {
        this.#busy = false;
        if (this.#generation !== null && this.activation().epoch !== permit.epoch) this.close();
      }
    }
  }
}

/** 注册单次平台动作，禁止上游失败自动重试形成请求循环。 */
export function createBossPlatformTaskHandler(
  service: Pick<PlatformBrowsingService, 'execute'>,
  logResponse?: PlatformResponseLog,
): TaskHandler<PlatformCommand, PlatformResult> {
  return createPlatformTaskHandler('boss', service, logResponse);
}

/** 由运行时提供的本地响应日志，任务执行路径只传递失败正文。 */
type PlatformResponseLog = (
  taskId: string,
  provider: PlatformProviderKey,
  response: PlatformResponseDiagnostic,
) => Promise<void>;

/** 由可信装配选择平台，客户端 payload 不允许覆盖 provider 或并发域。 */
export function createPlatformTaskHandler(
  providerKey: PlatformProviderKey,
  service: Pick<PlatformBrowsingService, 'execute'>,
  logResponse?: PlatformResponseLog,
): TaskHandler<PlatformCommand, PlatformResult> {
  const payloadSchema = platformCommandSchema(providerKey);
  return {
    executionAffinity: `platform:${providerKey}`,
    executionAffinityGroup: 'platform.cdp',
    releasesExecutionAffinity: (output) =>
      output.status === 'disconnected' || output.status === 'selection_required',
    taskType: `platform.${providerKey}`,
    queueKey: 'platform.acquisition',
    // 每个平台独立推进。等待本平台的请求间隔时，其他平台仍能领取任务。
    defaultQueueConcurrency: platformProviderKeys.length,
    payloadSchema,
    outputSchema: platformResultSchema,
    defaultMaxAttempts: 1,
    manualRetryPayload: (payload) => {
      // 1、失败任务的手动重试显式重连；普通 Worker 领取不得重建连接。
      const command = payloadSchema.parse(payload);
      if (command.action !== 'acquire') return command;
      // 2、普通重试会清除当前进度，只有来源页的显式断点操作可以沿用旧轮次。
      delete command.resumeFromTaskId;
      return { ...command, reconnect: true };
    },
    leaseDurationMs: 60_000,
    concurrencyKey: () => `platform:${providerKey}`,
    lateCancellationPolicy: (result) => (result.status === 'saved' ? 'complete' : 'cancel'),
    async execute(context, payload) {
      const taskId = context.taskId;
      if (!taskId) throw new TaskExecutionError('invalid_config', 'Platform task ID is required.');
      try {
        const execute = (): Promise<PlatformResult> =>
          observePlatformWindows(
            (outcome) => {
              const fields = { taskId, provider: providerKey, outcome };
              if (outcome === 'failed') context.logger.warn('platform.window.cleanup', fields);
              else context.logger.info('platform.window.cleanup', fields);
            },
            () => service.execute(payload, taskId, context.signal, context.logger),
          );
        return await (logResponse
          ? withPlatformResponseDiagnostics(execute, async (response) => {
              try {
                await logResponse(taskId, providerKey, response);
              } catch {
                context.logger.warn('platform.response_log_failed', {
                  taskId,
                  provider: providerKey,
                });
              }
            })
          : execute());
      } catch (error) {
        if (context.signal.aborted)
          throw new TaskExecutionError('cancelled', 'Platform request cancelled.', {
            cause: error,
          });
        throw new TaskExecutionError(
          'permanent',
          error instanceof PlatformError
            ? error.message
            : 'Platform operation failed. Reconnect or inspect local database health.',
          { cause: error },
        );
      }
    },
  };
}

/** 保留既有 BOSS 装配名称与任务协议兼容。 */
export { PlatformBrowsingService as BossPlatformService };
