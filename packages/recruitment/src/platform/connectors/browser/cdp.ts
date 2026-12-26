import path from 'node:path';
import {
  PlatformError,
  platformConnectionIssue,
  type PlatformProviderKey,
  type PlatformSession,
  type PlatformSessionProvider,
} from '@jobhunter/recruitment/platform-contracts';
import { z } from 'zod';
import { recordPlatformRequest } from '../../application/platform-requests.js';
import { browserPortFile } from './browser-discovery.js';
import { CdpConnectionManager, type CdpConnectionLease } from './cdp-connection.js';
import { PlatformRequestPacer, type PlatformNetwork } from './request-pacing.js';

/** 调用方可指定已授权的调试目标和搜索条件；协议校验由平台负责。 */
export type PlatformConnectInput = Parameters<PlatformSessionProvider['connect']>[0];

/** 平台确定官网入口与允许借用的目标，宿主按此分配页面。 */
export interface PlatformPagePlan {
  readonly entryUrl: string;
  readonly keepObservation: boolean;
  readonly acceptsTarget: (url: URL) => boolean;
}

/** 单个租约持有的事件处理器；初始化失败也能释放已建立的部分会话。 */
interface SessionObservation {
  session?: PlatformSession | undefined;
  onEvent?: ((message: unknown) => void) | undefined;
  rejectObservation?: (() => void) | undefined;
  clearObservation?: (() => void) | undefined;
}

/** 插件操作当前租约的页面，独立详情页必须明确登记用途，以便精确留出验证窗口。 */
export interface PlatformPageContext {
  readonly input: PlatformConnectInput;
  readonly signal: AbortSignal;
  readonly attached: { readonly sessionId: string };
  readonly target: { readonly targetId: string };
  readonly targetUrl: URL;
  readonly ownedTarget: string | undefined;
  readonly ownedEntryUrl: string;
  readonly observation: SessionObservation;
  readonly call: (
    method: string,
    params: unknown,
    sessionId?: string,
    signal?: AbortSignal,
  ) => Promise<unknown>;
  readonly openOwnedPage: (kind?: 'list' | 'navigation') => Promise<void>;
  readonly createOwnedPage: (purpose: 'detail') => Promise<string>;
  /** 同轮其他关键词或闲置页面触发访问限制时，通知全部尚未完成的页面动作。 */
  readonly gateSignal: AbortSignal;
  readonly reportGate: (targetId: string, error: PlatformError) => void;
}

/** 只识别明确的安全验证，普通访问拒绝、限流和登录过期均须清理窗口。 */
function requiresVerification(error: unknown): error is PlatformError {
  return (
    error instanceof PlatformError &&
    error.category === 'access_blocked' &&
    (error.reason === 'verification_required' ||
      error.reason === 'security_check' ||
      error.reason === 'redirect_challenge' ||
      error.evidence?.verificationMethod === 'sms')
  );
}

/** 共享宿主只分配浏览器连接和页面租约，站点协议由子类提供。 */
export abstract class CdpSessionProvider implements PlatformSessionProvider {
  /** 同一平台所有词级页面和 HTTP 请求共享间隔，不随关键词切换重置。 */
  protected readonly pacer: PlatformRequestPacer;

  public constructor(
    private readonly providerKey: PlatformProviderKey,
    protected readonly backgroundWindow = true,
    requestIntervalMs = 0,
    private readonly connections?: CdpConnectionManager,
    network?: PlatformNetwork,
  ) {
    this.pacer = new PlatformRequestPacer(requestIntervalMs, Date.now, network);
  }
  /** 在获取连接之前验证平台输入并固定目标范围。 */
  protected abstract plan(input: PlatformConnectInput): PlatformPagePlan;
  /** 初始化当前租约上的协议会话；建立过程中登记观察器以便取消。 */
  protected abstract open(context: PlatformPageContext): Promise<PlatformSession>;

  public async connect(
    input: PlatformConnectInput,
    callerSignal: AbortSignal,
  ): Promise<PlatformSession> {
    // 1、先校验调用者和目标范围，再接触浏览器。
    const issue = platformConnectionIssue(this.providerKey, input);
    if (issue) throw new PlatformError('session_unavailable', null, issue.reason);
    const { entryUrl: ownedEntryUrl, keepObservation, acceptsTarget } = this.plan(input);
    const portFile = input.portFile ?? browserPortFile(this.connections?.browser);
    if (
      !path.isAbsolute(portFile) ||
      path.basename(portFile) !== 'DevToolsActivePort' ||
      (input.targetId !== undefined && !/^[\w-]{1,128}$/.test(input.targetId))
    )
      throw new PlatformError('session_unavailable');
    const signal = AbortSignal.any([callerSignal, AbortSignal.timeout(120_000)]);
    const connections = this.connections ?? new CdpConnectionManager();
    let connection: CdpConnectionLease | undefined;
    let handedOff = false;
    const observation: SessionObservation = {};
    let release: ((error?: unknown) => Promise<void>) | undefined;
    let initializationError: unknown;
    let creatingOwned = false;
    try {
      // 2、Worker 注入的管理器跨平台／关键词复用 Socket，租约独占页面与观察器。
      const lease = await connections.acquire(portFile, signal);
      connection = lease;
      let disconnected = false;
      const disconnectListeners = new Set<() => void>();
      const abort = (): void => {
        // 2.a、创建命令已发出时短暂等待返回 ID，取消后仍能只清理自己的页。
        if (creatingOwned) return;
        observation.rejectObservation?.();
        observation.session?.disconnect();
        if (release) void release();
        else void lease.release();
      };
      signal.addEventListener('abort', abort, { once: true });
      lease.onDisconnected(() => {
        observation.rejectObservation?.();
        observation.clearObservation?.();
        observation.session?.disconnect();
        // 2.a、底层关闭只通知本地订阅者；不请求官网或建立新连接。
        disconnected = true;
        for (const listener of disconnectListeners) listener();
        disconnectListeners.clear();
      });
      lease.observe((raw) => {
        observation.onEvent?.(raw);
      });
      try {
        const call = (
          method: string,
          params: unknown,
          sessionId?: string,
          operationSignal: AbortSignal = signal,
        ): Promise<unknown> => lease.call(method, params, sessionId, operationSignal);
        const ownedTargets = new Set<string>();
        let detailTarget: string | undefined;
        let verification: { targetId: string; error: PlatformError } | undefined;
        const roundGate = input.roundGate ?? new AbortController();
        /** 仅登记最初触发的自建窗口。发起请求的页面未必是实际进入验证的页面。 */
        const reportGate = (targetId: string, error: PlatformError): void => {
          if (roundGate.signal.aborted || !ownedTargets.has(targetId)) return;
          if (requiresVerification(error)) verification = { targetId, error };
          roundGate.abort(error);
        };
        /** 同一轮各词级租约会收到相同的终止异常，只有原始抛错页面可以保留。 */
        const observeVerification = async <T>(
          targetId: string | undefined,
          operation: () => Promise<T>,
        ): Promise<T> => {
          try {
            return await operation();
          } catch (error) {
            if (targetId && !roundGate.signal.aborted && requiresVerification(error))
              verification = { targetId, error };
            throw error;
          }
        };
        let releasing: Promise<void> | undefined;
        lease.setCleanup(async () => {
          // 2.c、只关闭本租约自建页；借用页和临时 attach 由租约统一 detach。
          observation.clearObservation?.();
          observation.session?.disconnect();
          for (const targetId of ownedTargets) {
            await call(
              'Target.closeTarget',
              { targetId },
              undefined,
              AbortSignal.timeout(5_000),
            ).catch(() => undefined);
          }
        });
        release = (error) => {
          if (releasing) return releasing;
          // 2.d、只移交触发验证的自建页。租约仍完整解绑，后续同步不再控制此页。
          if (
            verification &&
            (verification.error === error || verification.error === roundGate.signal.reason)
          )
            ownedTargets.delete(verification.targetId);
          releasing = (async () => {
            await lease.release();
            // 2.e、独立诊断仍独占 Socket；共享 Worker 只释放租约、不关闭管理器。
            if (!this.connections) await connections.close();
          })();
          return releasing;
        };
        const targets = input.targetId
          ? z
              .object({
                targetInfos: z.array(
                  z.object({ targetId: z.string(), type: z.string(), url: z.string() }),
                ),
              })
              .parse(await call('Target.getTargets', {}))
          : undefined;
        // 2.b、在响应返回后立即登记页面，取消也只清理本租约的资源。
        const createOwnedPage = async (purpose: 'list' | 'detail'): Promise<string> => {
          signal.throwIfAborted();
          creatingOwned = true;
          try {
            const targetId = z.object({ targetId: z.string().min(1) }).parse(
              await call(
                'Target.createTarget',
                {
                  url: 'about:blank',
                  // 1.a、窗口隔离与传输无关，HTTP 会话也不能占用用户工作窗口。
                  ...(this.backgroundWindow ? { newWindow: true, background: true } : {}),
                },
                undefined,
                AbortSignal.timeout(5_000),
              ),
            ).targetId;
            ownedTargets.add(targetId);
            if (purpose === 'detail') detailTarget = targetId;
            signal.throwIfAborted();
            return targetId;
          } finally {
            creatingOwned = false;
          }
        };
        const ownedTarget = input.targetId ? undefined : await createOwnedPage('list');
        const target = input.targetId
          ? targets?.targetInfos.find(
              (item) => item.targetId === input.targetId && item.type === 'page',
            )
          : ownedTarget
            ? { targetId: ownedTarget, type: 'page', url: ownedEntryUrl }
            : undefined;
        if (!target)
          throw new PlatformError('session_unavailable', null, 'platform_page_not_found');
        const targetUrl = new URL(target.url);
        if (!acceptsTarget(targetUrl)) throw new PlatformError('session_unavailable');
        const attached = z
          .object({ sessionId: z.string() })
          .parse(await call('Target.attachToTarget', { targetId: target.targetId, flatten: true }));
        /** 监听就绪后仅打开一次新页；借用调试页不导航，后续获取不调用此入口。 */
        const navigate = async (kind: 'list' | 'navigation'): Promise<void> => {
          recordPlatformRequest(kind);
          const result = z
            .object({ errorText: z.string().optional() })
            .parse(await call('Page.navigate', { url: ownedEntryUrl }, attached.sessionId));
          if (result.errorText) throw new PlatformError('session_unavailable');
        };
        const openOwnedPage = async (kind: 'list' | 'navigation' = 'navigation'): Promise<void> => {
          if (!ownedTarget) return;
          return this.pacer.run(signal, () => navigate(kind));
        };
        // 3、插件仅在明确连接动作中创建本站会话。
        const session = await observeVerification(ownedTarget, () =>
          this.open({
            input,
            signal,
            call,
            target,
            targetUrl,
            attached,
            ownedTarget,
            ownedEntryUrl,
            observation,
            openOwnedPage,
            createOwnedPage,
            gateSignal: roundGate.signal,
            reportGate,
          }),
        );
        observation.session = session;
        if (!keepObservation)
          await call('Target.detachFromTarget', { sessionId: attached.sessionId });
        signal.throwIfAborted();
        const resume = session.resume?.bind(session);
        // 4、移交会话后继续监听真实断线，显式断开只释放当前租约。
        if (!lease.available) throw new Error('connection closed');
        handedOff = true;
        return {
          onDisconnected: (listener) => {
            if (disconnected || !lease.available) listener();
            else disconnectListeners.add(listener);
            return () => {
              disconnectListeners.delete(listener);
            };
          },
          readNext: (requestSignal) =>
            observeVerification(ownedTarget, () => session.readNext(requestSignal)),
          detailEvidence: (id) => session.detailEvidence?.(id) ?? {},
          readDetail: (id, requestSignal) =>
            observeVerification(detailTarget ?? ownedTarget, () =>
              session.readDetail(id, requestSignal),
            ),
          ...(session.discardDetail
            ? { discardDetail: (id: string) => session.discardDetail?.(id) }
            : {}),
          ...(resume
            ? {
                resume: (requestSignal, options) =>
                  observeVerification(ownedTarget, () => resume(requestSignal, options)),
              }
            : {}),
          release,
          disconnect: () => {
            observation.clearObservation?.();
            session.disconnect();
            void release?.();
          },
        };
      } finally {
        signal.removeEventListener('abort', abort);
      }
    } catch (error) {
      initializationError = error;
      if (error instanceof PlatformError) throw error;
      throw new PlatformError('session_unavailable');
    } finally {
      observation.rejectObservation?.();
      observation.rejectObservation = undefined;
      if (!handedOff || !keepObservation) observation.onEvent = undefined;
      if (!handedOff) {
        observation.clearObservation?.();
        observation.session?.disconnect();
        await release?.(initializationError);
        await connection?.release();
        if (!this.connections) await connections.close();
      }
    }
  }
}
