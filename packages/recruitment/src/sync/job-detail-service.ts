import { sourceTaxonomy } from './family-scope.js';
import { decideExplicitClosure, decideJobMerge } from '@jobhunter/recruitment/domain';
import {
  contentHash,
  type Clock,
  type ContentHash,
  type IdGenerator,
  type JobSourceId,
  type SyncRunId,
} from '@jobhunter/common/domain';
import {
  canonicalizeOfficialUrl,
  isSourceError,
  SourceError,
  sourceTransport,
  type AdapterRegistry,
  type DiscoveredJob,
  type SourceHttpClient,
  type SourcePageClient,
} from '@jobhunter/recruitment/source-contracts';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import type { SyncRepository } from './model.js';

/** 应用层数据结构或端口契约。 */
export interface JobDetailCommand {
  readonly sourceId: JobSourceId;
  readonly runId: SyncRunId;
  readonly listContentHash: ContentHash;
  readonly adapterVersion: string;
  readonly discovered: DiscoveredJob;
}

/** 批次完成位置包含跳过项，只有写入当前详情缓存才算补全。 */
export type JobDetailOutcome = 'enriched' | 'missing_official_body' | 'superseded' | 'closed';

/** 编排职位详情补抓、规范化和修订写入。 */
export class JobDetailService {
  readonly #uow: UnitOfWork;
  readonly #registry: AdapterRegistry;
  readonly #http: SourceHttpClient;
  readonly #page: SourcePageClient | undefined;
  readonly #clock: Clock;
  readonly #ids: IdGenerator;
  readonly #normalizerVersion: string;

  /** 执行应用组件对外暴露的操作。 */
  public constructor(input: {
    readonly uow: UnitOfWork;
    readonly registry: AdapterRegistry;
    readonly http: SourceHttpClient;
    readonly page?: SourcePageClient;
    readonly clock: Clock;
    readonly ids: IdGenerator;
    readonly normalizerVersion: string;
  }) {
    this.#uow = input.uow;
    this.#registry = input.registry;
    this.#http = input.http;
    this.#page = input.page;
    this.#clock = input.clock;
    this.#ids = input.ids;
    this.#normalizerVersion = input.normalizerVersion;
  }

  /** 执行详情抓取，返回本次写入或跳过的结果。 */
  public async run(command: JobDetailCommand, signal: AbortSignal): Promise<JobDetailOutcome> {
    signal.throwIfAborted();
    const source = this.#uow.run(({ sync }) => sync.getSource(command.sourceId));
    if (!source?.enabled) throw new SourceError('invalid_config', 'Source is not enabled.');
    const registered = this.#registry.resolve(source.adapterKey, source.config);
    if (
      registered.metadata.version !== command.adapterVersion ||
      registered.metadata.capabilities.detail !== 'deferred' ||
      !registered.adapter.fetchDetail
    ) {
      throw new SourceError(
        'invalid_config',
        'Deferred detail task no longer matches its adapter.',
      );
    }

    const discovered: DiscoveredJob = {
      ...command.discovered,
      sourceUrl: canonicalizeOfficialUrl(
        command.discovered.sourceUrl,
        registered.metadata.officialHosts,
      ),
    };
    // 1、排队期间列表可能已更新，旧输入无需发起请求。
    if (contentHash(discovered.raw) !== command.listContentHash)
      throw new SourceError('invalid_config', 'Detail task list hash differs from its input.');
    const isCurrent = (sync: SyncRepository): boolean =>
      sync.isCurrentDetailInput(source.id, discovered.externalJobId, command.listContentHash);
    if (!this.#uow.run(({ sync }) => isCurrent(sync))) return 'superseded';
    const requestedAt = this.#clock.now();
    let fetchingDetail = true;
    let writing = false;
    try {
      const detail = await registered.adapter.fetchDetail(discovered, {
        sourceId: source.id,
        companyId: source.companyId,
        requestId: `${command.runId}:${discovered.externalJobId}:detail`,
        config: registered.config,
        signal,
        timeoutMs: source.syncPolicy.requestTimeoutMs,
        ...sourceTransport(source.adapterKey, this.#http, this.#page, {
          requestIntervalMs: source.requestIntervalMs,
        }),
      });
      fetchingDetail = false;
      signal.throwIfAborted();
      const normalizedSourceJob = await registered.adapter.normalize(
        { discovered, detail },
        { sourceId: source.id, companyId: source.companyId, config: registered.config },
      );
      signal.throwIfAborted();
      const taxonomy = sourceTaxonomy(registered.adapter, discovered.raw, normalizedSourceJob.job);
      const normalized = {
        ...normalizedSourceJob.job,
        jobFamily: taxonomy.jobFamily,
        jobSubfamily: taxonomy.jobSubfamily,
      };
      if (
        normalized.sourceId !== source.id ||
        normalized.companyId !== source.companyId ||
        normalized.externalJobId !== discovered.externalJobId
      ) {
        throw new SourceError(
          'parse_changed',
          'Adapter detail normalization changed source identity.',
        );
      }

      const occurredAt = this.#clock.now();
      writing = true;
      return this.#uow.run<JobDetailOutcome>(({ jobs, sync }) => {
        // 2、网络等待期间可能又有一轮发现。缓存与正文必须通过同一事务内的检查。
        if (!isCurrent(sync)) return 'superseded';
        // 2.a、官网占位不能覆盖既有职位正文，也不能写成成功缓存。
        if (normalizedSourceJob.missingOfficialBody) return 'missing_official_body';
        sync.recordJobDetailSuccess({
          sourceId: source.id,
          externalJobId: discovered.externalJobId,
          listContentHash: command.listContentHash,
          adapterVersion: command.adapterVersion,
          detail,
          fetchedAt: occurredAt,
        });
        const current = jobs.findCurrent({
          sourceId: source.id,
          externalJobId: discovered.externalJobId,
        });
        if (!current) throw new Error('Current job is missing during detail enrichment.');
        const decision = decideJobMerge(current, normalized);
        if (decision.type !== 'revise') return 'enriched';
        jobs.persistDetailRevision({
          decision,
          revisionId: this.#ids.generate(),
          sourceUrl: discovered.sourceUrl,
          normalizerVersion: this.#normalizerVersion,
          occurredAt,
        });
        return 'enriched';
      });
    } catch (error) {
      // 取消与存储异常不属于官网详情失败，交给任务运行时处理原始异常。
      if (signal.aborted || writing) throw error;
      const occurredAt = this.#clock.now();
      // 3、迟到的失败也不能覆盖新输入的诊断或触发旧任务重试。
      const outcome = this.#uow.run(({ jobs, sync }) => {
        if (!isCurrent(sync)) return 'superseded' as const;
        // 3.a、仅详情适配器已核实的同一职位可以关闭。保留列表正文与观察时间，批次继续下一项。
        if (
          fetchingDetail &&
          isSourceError(error) &&
          error.closedJobId === discovered.externalJobId
        ) {
          const current = jobs.findCurrent({
            sourceId: source.id,
            externalJobId: discovered.externalJobId,
          });
          if (!current || current.lifecycle.lastSeenAt > requestedAt) return 'superseded' as const;
          const transition = decideExplicitClosure(current.lifecycle, occurredAt);
          jobs.setSourcePayloadHash(current.jobId, null);
          jobs.persistStatus({
            jobId: current.jobId,
            lifecycle: transition.next,
            syncRunId: command.runId,
            eventId: this.#ids.generate(),
            fromStatus: current.lifecycle.status,
            reason: transition.event?.reason ?? null,
            occurredAt,
            evidence: { policyVersion: source.syncPolicyVersion, sourceUrl: discovered.sourceUrl },
          });
          sync.clearJobDetailFailure(source.id, discovered.externalJobId, command.listContentHash);
          return 'closed' as const;
        }
        sync.recordJobDetailFailure({
          sourceId: source.id,
          externalJobId: discovered.externalJobId,
          listContentHash: command.listContentHash,
          adapterVersion: command.adapterVersion,
          errorCategory: isSourceError(error) ? error.category : 'internal',
          errorSummary: isSourceError(error)
            ? error.safeDiagnostic
            : 'Deferred detail enrichment failed.',
          occurredAt,
        });
        return null;
      });
      if (outcome) return outcome;
      if (isSourceError(error)) throw error;
      throw new SourceError('parse_changed', 'Deferred detail enrichment failed.', {
        cause: error,
      });
    }
  }
}
