import {
  PlatformError,
  type PlatformBatch,
  type PlatformDetailEvidence,
  type PlatformJobDetail,
  type PlatformListJob,
  type PlatformRowObserver,
  type PlatformSession,
  type PlatformSessionProvider,
} from '@jobhunter/recruitment/platform-contracts';
import type { PlatformProfileSearchPlan } from '../../contracts/profile-search.js';
import { clearPlatformResponse } from './response-diagnostics.js';

/** 页面租约提供异步收尾；纯协议会话只需释放内存。 */
export async function releasePlatformSession(
  session: PlatformSession,
  error?: unknown,
): Promise<void> {
  if (session.release) await session.release(error);
  else session.disconnect();
}

/** 多个词级会话共同组成一个平台逻辑连接，职位身份在提供方内去重。 */
class PlatformProfileSearchSession implements PlatformSession {
  readonly #sessions: readonly { keyword: string; session: PlatformSession }[];
  readonly #ended: boolean[];
  readonly #current = new Map<string, PlatformSession>();

  public constructor(sessions: readonly { keyword: string; session: PlatformSession }[]) {
    this.#sessions = sessions;
    this.#ended = sessions.map(() => false);
  }

  /** 任一词级连接断开都使整个逻辑连接失效。 */
  public onDisconnected(listener: () => void): () => void {
    const releases = this.#sessions.map(({ session }) => session.onDisconnected?.(listener));
    return () => {
      for (const release of releases) release?.();
    };
  }

  /** 显式读取每个未结束词的一批；跨词重复只保留第一条稳定身份。 */
  public async readNext(
    signal: AbortSignal,
    observe?: PlatformRowObserver,
  ): Promise<PlatformBatch> {
    // 1、上一批详情在应用层处理完毕后，才允许覆盖职位到词级会话的映射。
    this.#current.clear();
    const byId = new Map<
      string,
      {
        candidate: PlatformBatch['candidates'][number];
        position: number;
        keywordNumber: number;
      }
    >();
    const batches: NonNullable<PlatformBatch['searchBatches']>[number][] = [];
    let skipped = 0;
    let capacityReached = false;
    let received = 0;
    for (const [index, { keyword, session }] of this.#sessions.entries()) {
      signal.throwIfAborted();
      if (this.#ended[index]) {
        batches.push({ keyword, count: 0, hasMore: false });
        continue;
      }
      // 2、各词游标独立推进；失败不跳过后续词或伪装整批完成。
      // 后一个词可能在本地检查时失败，不能误记上一个词已经成功的响应。
      clearPlatformResponse();
      // 2.a、列表内排除项直接上报。跨词合并结束后再交付胜出的候选及其原位置。
      const keywordNumber = index + 1;
      const positions = new WeakMap<PlatformListJob, number>();
      const batch = await session.readNext(
        signal,
        observe &&
          ((job, position, reason) => {
            if (reason) observe(job, position, reason, keywordNumber);
            else positions.set(job, position);
          }),
      );
      // 任一关键词无法继续时整轮停止，不能只推进其他词使下一批丢失部分搜索范围。
      capacityReached ||= batch.capacityReached === true;
      this.#ended[index] = !batch.hasMore;
      batches.push({ keyword, count: batch.candidates.length, hasMore: batch.hasMore });
      skipped += batch.skippedMissingCompanyId ?? 0;
      received +=
        batch.receivedCount ?? batch.candidates.length + (batch.skippedMissingCompanyId ?? 0);
      const withinBatch = new Set<string>();
      for (const [row, candidate] of batch.candidates.entries()) {
        // 2.b、单词批次自身重复仍是协议异常，只有跨词重叠才允许合并。
        const position = positions.get(candidate) ?? row + 1;
        if (withinBatch.has(candidate.externalJobId)) throw new PlatformError('parse_changed');
        withinBatch.add(candidate.externalJobId);
        const prior = byId.get(candidate.externalJobId);
        if (prior) {
          const previous = prior.candidate;
          // 两个公开链接相同也可能指向不同内部职位，必须在释放任一详情之前取证。
          const previousSession = this.#current.get(candidate.externalJobId);
          const previousId = previousSession?.detailEvidence?.(candidate.externalJobId).internalId;
          const receivedId = session.detailEvidence?.(candidate.externalJobId).internalId;
          if (
            (previous.externalCompanyId &&
              candidate.externalCompanyId &&
              previous.externalCompanyId !== candidate.externalCompanyId) ||
            (previousId !== undefined && receivedId !== undefined && previousId !== receivedId)
          )
            throw new PlatformError('parse_changed', null, 'duplicate_identity');
          // 2.c、优先使用公司身份完整的候选，按被替换条目的词序和位置记录一次。
          if (previous.externalCompanyId || !candidate.externalCompanyId) {
            observe?.(candidate, position, 'duplicate', keywordNumber);
            session.discardDetail?.(candidate.externalJobId);
            continue;
          }
          observe?.(previous, prior.position, 'duplicate', prior.keywordNumber);
          previousSession?.discardDetail?.(candidate.externalJobId);
        }
        byId.set(candidate.externalJobId, { candidate, position, keywordNumber });
        this.#current.set(candidate.externalJobId, session);
      }
    }
    return {
      candidates: Array.from(byId.values(), ({ candidate, position, keywordNumber }) => {
        observe?.(candidate, position, undefined, keywordNumber);
        return candidate;
      }),
      ...(received > byId.size + skipped ? { receivedCount: received } : {}),
      hasMore: this.#ended.some((ended) => !ended),
      ...(capacityReached ? { capacityReached: true } : {}),
      searchBatches: batches,
      skippedMissingCompanyId: skipped,
    };
  }

  /** 按跨词去重后实际保留的候选取证，不能借用另一关键词的身份。 */
  public detailEvidence(externalJobId: string): PlatformDetailEvidence {
    const session = this.#current.get(externalJobId);
    if (!session) throw new PlatformError('session_unavailable');
    return session.detailEvidence?.(externalJobId) ?? {};
  }

  /** 跨批重复的已入库职位只释放所属会话的待处理状态。 */
  public discardDetail(externalJobId: string): void {
    this.#current.get(externalJobId)?.discardDetail?.(externalJobId);
    this.#current.delete(externalJobId);
  }

  /** 从持有当前候选的词级会话读取详情。 */
  public readDetail(externalJobId: string, signal: AbortSignal): Promise<PlatformJobDetail> {
    const session = this.#current.get(externalJobId);
    if (!session) throw new PlatformError('session_unavailable');
    return session.readDetail(externalJobId, signal);
  }

  /** 整轮共享同一个终止异常，只有触发验证的租约能认领并保留对应页面。 */
  public async release(error?: unknown): Promise<void> {
    this.#current.clear();
    await Promise.all(this.#sessions.map(({ session }) => releasePlatformSession(session, error)));
  }

  /** 释放全部词级连接，不保留浏览器认证或候选工作集。 */
  public disconnect(): void {
    for (const { session } of this.#sessions) session.disconnect();
    this.#current.clear();
  }
}

/** 逐词建立真实搜索会话；任何初始化失败都清理已创建的会话。 */
export async function connectPlatformProfileSearch(
  provider: PlatformSessionProvider,
  plan: PlatformProfileSearchPlan,
  input: Parameters<PlatformSessionProvider['connect']>[0],
  signal: AbortSignal,
): Promise<PlatformSession> {
  const sessions: { keyword: string; session: PlatformSession }[] = [];
  const roundGate = new AbortController();
  try {
    // 1、连接按资料词序串行建立，每个词固定自己的查询与分页状态。
    for (const keyword of plan.keywords) {
      signal.throwIfAborted();
      roundGate.signal.throwIfAborted();
      clearPlatformResponse();
      const session = await provider.connect(
        { ...input, roundGate, search: { keyword, city: '' } },
        signal,
      );
      sessions.push({ keyword, session });
      roundGate.signal.throwIfAborted();
    }
    return new PlatformProfileSearchSession(sessions);
  } catch (error) {
    // 2、失败不得留下部分可用的后台页或借用旧推荐会话。
    await Promise.all(sessions.map(({ session }) => releasePlatformSession(session, error)));
    throw error;
  }
}
