import { createHash } from 'node:crypto';
import { z } from 'zod';
import { platformWindowReporter } from '../../application/platform-requests.js';
import type { CdpConnectionLease, CdpConnectionManager } from './cdp-connection.js';

/** 只记本项目发起的主文档加载，URL 只参与相等性核对，查询参数不留在回收队列中。 */
interface OwnedDocument {
  readonly frameId: string;
  readonly loaderId: string;
  readonly urlDigest: string;
  readonly originDigest: string;
}

/** 断线后只在原管理器的下次显式连接中尝试一次，过期或证据不足均放弃。 */
interface PendingPage {
  readonly browser: string;
  readonly targetId: string;
  readonly document: OwnedDocument;
  readonly expires: number;
}

const pending = new WeakMap<CdpConnectionManager, PendingPage[]>();
const identifier = z.string().min(1).max(128);
const attached = z.object({ sessionId: identifier });
const navigated = z.object({
  frameId: identifier,
  loaderId: identifier,
  errorText: z.undefined().optional(),
});

/** 使用完整地址识别断线文档，同一租约内允许正常分页更新查询参数。 */
function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** 管理单次租约的自建页面。借用页与已移交验证页不进入清理集合。 */
export class CdpOwnedPages {
  readonly #report = platformWindowReporter();
  // 未发起导航时是新建空白页，null 表示已经发出导航但缺少有效的文档回执。
  readonly #pages = new Map<string, { sessionId?: string; document?: OwnedDocument | null }>();

  public constructor(
    private readonly manager: CdpConnectionManager,
    private readonly lease: CdpConnectionLease,
  ) {}

  /** 创建命令返回目标后即登记，取消也能清理尚未导航的空白页。 */
  public add(targetId: string): void {
    this.#pages.set(targetId, {});
  }

  /** 借用页和用户接管的目标不再参与本租约的中止判定。 */
  public has(targetId: string): boolean {
    return this.#pages.has(targetId);
  }

  /** 识别验证页后立即移交，避免断线清理先于上层接收异常。 */
  public preserve(targetId: string): void {
    if (this.#pages.delete(targetId)) this.#report('preserved');
  }

  /** 只将项目发出的导航命令和成功回执配对，不根据用户页面事件推定所有权。 */
  public call(
    method: string,
    params: unknown,
    sessionId: string | undefined,
    signal: AbortSignal,
  ): Promise<unknown> {
    const command = this.lease.call(method, params, sessionId, signal);
    if (method === 'Target.attachToTarget') {
      return command.then((result) => {
        const target = z.object({ targetId: identifier }).safeParse(params);
        const session = attached.safeParse(result);
        const page = target.success && this.#pages.get(target.data.targetId);
        // 部分插件临时附加同一页面读取上下文，不能覆盖仍在监听的原会话。
        if (page && session.success) page.sessionId ??= session.data.sessionId;
        return result;
      });
    }
    if (method === 'Target.detachFromTarget') {
      const session = attached.safeParse(params);
      if (session.success)
        for (const page of this.#pages.values())
          if (page.sessionId === session.data.sessionId) delete page.sessionId;
    }
    if (method !== 'Page.navigate' || !sessionId) return command;
    const page = [...this.#pages.values()].find((item) => item.sessionId === sessionId);
    if (!page) return command;
    // 取消、超时或缺少加载标识均不能把已经跳转的页面当作初始空白页。
    page.document = null;
    return command.then((result) => {
      const destination = z.object({ url: z.string() }).safeParse(params);
      const url = destination.success && URL.parse(destination.data.url);
      const frame = navigated.safeParse(result);
      if (url && url.protocol === 'https:' && frame.success) {
        page.document = {
          frameId: frame.data.frameId,
          loaderId: frame.data.loaderId,
          urlDigest: digest(url.href),
          originDigest: digest(url.origin),
        };
      }
      return result;
    });
  }

  /** 只在已授权的显式连接中核对旧页，重新指定为借用目标的页直接移交。 */
  public async recover(borrowed: string | undefined, signal: AbortSignal): Promise<void> {
    const queue = pending.get(this.manager);
    if (!queue?.length) return;
    // 在首个 await 前领取，避免多个并行关键词都尝试关闭同一目标。
    const mine = queue.filter((item) => item.browser === this.lease.browserIdentity);
    pending.set(
      this.manager,
      queue.filter(
        (item) => item.browser !== this.lease.browserIdentity && item.expires > Date.now(),
      ),
    );
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(5_000)]);
    for (const { targetId, document, expires } of mine) {
      if (expires <= Date.now() || targetId === borrowed || deadline.aborted) {
        this.#report('skipped');
        continue;
      }
      await this.#close(targetId, document, undefined, true, deadline);
    }
  }

  /** 清理失败不影响其他目标，断线后也不主动获取浏览器连接。 */
  public async cleanup(): Promise<void> {
    for (const [targetId, page] of this.#pages)
      await this.#close(targetId, page.document, page.sessionId, false, AbortSignal.timeout(5_000));
    this.#pages.clear();
  }

  /** 只查询待验目标，不枚举、不附加其他页面；已有调试器控制时放弃。 */
  async #inspect(
    targetId: string,
    document: OwnedDocument,
    recovery: boolean,
    signal: AbortSignal,
  ): Promise<string | undefined> {
    const info = z
      .object({
        targetInfo: z.object({
          targetId: z.literal(targetId),
          type: z.literal('page'),
          url: z.string(),
          attached: z.literal(false),
          openerId: z.undefined().optional(),
          subtype: z.undefined().optional(),
        }),
      })
      .safeParse(await this.lease.call('Target.getTargetInfo', { targetId }, undefined, signal));
    if (!info.success) return;
    const url = URL.parse(info.data.targetInfo.url);
    if (!url || digest(url.origin) !== document.originDigest) return;
    if (recovery && digest(url.href) !== document.urlDigest) return;
    const target = await this.lease.call(
      'Target.attachToTarget',
      { targetId, flatten: true },
      undefined,
      signal,
    );
    return attached.parse(target).sessionId;
  }

  /** 同一主文档允许正常站内点击及翻页。断线后还需核对完整 URL 和用户接管迹象。 */
  async #matches(
    document: OwnedDocument,
    sessionId: string,
    recovery: boolean,
    signal: AbortSignal,
  ): Promise<boolean> {
    if (recovery) {
      const state = await this.lease.call(
        'Runtime.evaluate',
        {
          expression: `!document.hasFocus() && navigator.userActivation?.hasBeenActive === false &&
            !document.querySelector('input[type=password],input[autocomplete=one-time-code],[class*=captcha i],[id*=captcha i]') &&
            !/安全验证|短信验证|滑块验证|人机验证/.test(document.title)`,
          returnByValue: true,
          silent: true,
        },
        sessionId,
        signal,
      );
      if (!z.object({ result: z.object({ value: z.literal(true) }) }).safeParse(state).success)
        return false;
    }
    const tree = await this.lease.call('Page.getFrameTree', {}, sessionId, signal);
    const frame = z.object({
      id: z.literal(document.frameId),
      loaderId: z.literal(document.loaderId),
      url: z.string(),
    });
    const observed = z.object({ frameTree: z.object({ frame }) }).safeParse(tree);
    if (!observed.success) return false;
    const url = URL.parse(observed.data.frameTree.frame.url);
    if (!url || /\/(security|verify|captcha|intercept|passport)\b/iu.test(url.pathname))
      return false;
    return recovery
      ? digest(url.href) === document.urlDigest
      : digest(url.origin) === document.originDigest;
  }

  /** Chrome 明确确认成功才记为已关闭，拒绝、断线和超时均留下失败结果。 */
  async #close(
    targetId: string,
    document: OwnedDocument | null | undefined,
    sessionId: string | undefined,
    recovery: boolean,
    signal: AbortSignal,
  ): Promise<void> {
    let temporary: string | undefined;
    try {
      if (document === null) {
        // 导航结果不确定时，只回收仍由当前租约附加、确认未离开空白文档的页面。
        const tree =
          sessionId && (await this.lease.call('Page.getFrameTree', {}, sessionId, signal));
        const blank = z.object({
          frameTree: z.object({
            frame: z.object({ url: z.literal('about:blank') }),
            childFrames: z.array(z.unknown()).max(0).optional(),
          }),
        });
        if (!blank.safeParse(tree).success) {
          this.#report('skipped');
          return;
        }
      } else if (document) {
        if (!sessionId) temporary = await this.#inspect(targetId, document, recovery, signal);
        const active = sessionId ?? temporary;
        if (!active || !(await this.#matches(document, active, recovery, signal))) {
          this.#report('skipped');
          return;
        }
      }
      if (temporary && recovery) {
        // 避免关闭旧页产生的分离事件误伤正在建立的新租约。
        await this.lease.call(
          'Target.detachFromTarget',
          { sessionId: temporary },
          undefined,
          signal,
        );
        temporary = undefined;
      }
      const result = await this.lease.call('Target.closeTarget', { targetId }, undefined, signal);
      z.object({ success: z.literal(true) }).parse(result);
      this.#report(recovery ? 'recovered' : 'closed');
    } catch {
      this.#report('failed');
      if (recovery || !document) return;
      const queue = pending.get(this.manager) ?? [];
      queue.push({
        browser: this.lease.browserIdentity,
        targetId,
        document,
        expires: Date.now() + 30 * 60_000,
      });
      pending.set(this.manager, queue.slice(-16));
    } finally {
      // 活动租约的附加由连接统一解绑，重连核实的临时会话用完即释放。
      if (temporary && recovery)
        await this.lease
          .call('Target.detachFromTarget', { sessionId: temporary }, undefined, signal)
          .catch(() => undefined);
    }
  }
}
