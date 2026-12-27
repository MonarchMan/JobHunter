import { setTimeout as delay } from 'node:timers/promises';
import {
  PageBoundary,
  SourceError,
  classifyStatus,
  type SourcePageCollectionPage,
} from '@jobhunter/recruitment/source-contracts';
import { runBrowserRequest, type BrowserCollector } from '../../shared/browser/collector.js';
import { host, listing, listPath, sections } from './catalog.js';
import { checkListUrl, matchesScope, pageSize, type EspressifPage } from './protocol.js';

/** 仅声明浏览器求值用到的 DOM 接口，不给 Node 侧运行时引入全局浏览器类型。 */
interface ListNode {
  readonly textContent: string;
  readonly href: string;
  readonly form?: object;
  querySelector(selector: string): ListNode | null;
  querySelectorAll(selector: string): Iterable<ListNode>;
  getAttribute(name: string): string | null;
  cloneNode(deep: boolean): ListNode;
  after(text: string): void;
}
declare const document: ListNode & { title: string; body: { innerText: string } };
declare const FormData: new (form: object) => Iterable<[string, string]>;

/** 在官网页面读取筛选表单及左栏原始行。右栏是当前选中职位的副本。 */
function readPage(): EspressifPage {
  const view = document.querySelector('.view-job-search');
  const input = document.querySelector('input[name="title"]');
  const pager = view?.querySelector('.job-search-table-page-wrap ul.pager');
  const text = document.body.innerText;
  const count = /找到\s*(\d+)\s*个职位/u.exec(text);
  const rows = view?.querySelectorAll(
    '.job-search-table-content-left .item-list-wrap > ul.item-list > li.views-row',
  );
  return {
    challenge: /确认您是人类|人机验证|安全验证|verify you are human|captcha/iu.test(
      document.title + '\n' + text.slice(0, 500),
    ),
    filters: view && input?.form ? [...new FormData(input.form)] : null,
    records: Array.from(rows ?? [], (row) => {
      // 隐藏正文的 innerText 会丢段落边界，直接从官网原始段落还原换行。
      const body = row.querySelector('.item-desc-content')?.cloneNode(true);
      for (const node of body?.querySelectorAll('br, p, li, div') ?? []) node.after('\n');
      return {
        share: row.querySelector('.item-share')?.getAttribute('data-share') ?? '',
        title: row.querySelector('.item-title')?.textContent.trim() ?? '',
        kind: row.querySelector('.item-classification')?.textContent.trim() ?? '',
        family: row.querySelector('.item-function')?.textContent.trim() ?? '',
        cities: [...row.querySelectorAll('.item-location .term-tree-list span')]
          .map((node) => node.textContent.trim())
          .filter(Boolean),
        date: row.querySelector('.item-date')?.textContent.trim() ?? '',
        description: body?.textContent.replace(/\n{3,}/gu, '\n\n').trim() ?? '',
        apply: row.querySelector('.item-btn a[href]')?.href ?? '',
      };
    }),
    total: count ? Number(count[1]) : null,
    empty: /暂无(?:相关|符合条件的)?(?:招聘)?(?:职位|岗位)|没有找到.*(?:职位|岗位)/u.test(
      view?.querySelector('.view-empty')?.textContent.trim() ?? '',
    ),
    current: pager ? Number(pager.querySelector('.pager-current')?.textContent) : null,
    next: pager?.querySelector('li.pager-next a')?.href ?? null,
    last: pager?.querySelector('li.pager-last a')?.href ?? null,
  };
}

/** 同一轮始终使用同一匿名页面。每次真实导航各申请一次网络许可。 */
export const collectEspressifJobs: BrowserCollector = async (page, request, options) => {
  const channel = (['intern', 'campus', 'social'] as const).find(
    (key) => request.sourceKey === 'espressif.' + key,
  );
  if (
    !channel ||
    request.url !== listing(channel) ||
    request.listEndpointPath !== listPath ||
    !request.allowedHosts.includes(host) ||
    request.pageSize !== pageSize
  )
    throw new SourceError('invalid_config', '乐鑫官网入口或招聘项目不匹配。');

  const signal = AbortSignal.any([
    request.signal,
    AbortSignal.timeout(request.operationTimeoutMs ?? 3600000),
  ]);
  const close = (): void => {
    void page.close().catch(() => undefined);
  };
  signal.addEventListener('abort', close, { once: true });
  // 官网连续导航可能要求人机验证；重提筛选和翻页至少间隔五秒，尊重更慢的用户设置。
  const interval = Math.max(
    5000,
    request.minimumRequestIntervalMs ?? 0,
    request.requestIntervalMs ?? 0,
  );
  let last = 0;
  // 1、确认主文档与站点边界，验证页和限流绝不走筛选恢复分支。
  const read = async (address: string, number: number): Promise<EspressifPage> => {
    checkListUrl(address, channel, number);
    if (last) await delay(Math.max(0, last + interval - Date.now()), undefined, { signal });
    return runBrowserRequest(
      request,
      signal,
      async () => {
        last = Date.now();
        const response = await page.goto(address, {
          waitUntil: 'domcontentloaded',
          timeout: options.navigationTimeoutMs ?? request.timeoutMs,
        });
        if (!response) throw new SourceError('temporary', '乐鑫列表未返回主文档。');
        if (response.status() === 405 && /确认您是人类|验证|captcha/iu.test(await page.title()))
          throw new SourceError('access_blocked', '乐鑫官网要求人机验证（HTTP 405）。');
        // Playwright 用换行拼接重复的 Vary 头，不能把全部响应头交给 Node 的 Headers。
        const retryAfter = response.headers()['retry-after']?.split('\n')[0];
        classifyStatus(
          response.status(),
          retryAfter ? new Headers({ 'retry-after': retryAfter }) : undefined,
        );
        checkListUrl(page.url(), channel, number);
        if ((await response.body()).length > request.maximumResponseBytes)
          throw new SourceError('parse_changed', '乐鑫列表超出页面大小限制。');
        const state = await page.evaluate(readPage);
        if (state.challenge) throw new SourceError('access_blocked', '乐鑫官网要求人机验证。');
        return state;
      },
      close,
    );
  };

  try {
    const pages: SourcePageCollectionPage[] = [];
    const boundary = new PageBoundary();
    const limit = Math.min(request.maximumPages, options.maximumPages ?? request.maximumPages);
    let address = request.url;
    let reason: string | null = 'maximum_pages_reached';
    let reset = false;
    let expected: number | null = null;
    let changed = false;
    let ambiguousEnd = false;
    let returned = 0;
    for (let number = 1; number <= limit; number++) {
      // 2、缓存可能将别人的关键词和单个子分类带入首页，丢弃该响应后只重提一次。
      let state = await read(address, number);
      if (number === 1 && state.filters && !matchesScope(channel, state.filters)) {
        reset = true;
        address = listing(channel, true);
        state = await read(address, number);
      }
      const { records, filters, current, next, total } = state;
      if (
        !filters ||
        !matchesScope(channel, filters) ||
        records.some((row) => !Object.hasOwn(sections[channel], row.kind))
      )
        throw new SourceError('parse_changed', '乐鑫列表筛选或职位分类与招聘项目不符。');
      if (records.length === 0 && (!state.empty || number !== 1 || next || current !== null))
        throw new SourceError('parse_changed', '乐鑫官网未明确确认空列表。');

      // 3、页码、终页和下一页链接必须相互一致；总数仅用于未见职位的下架保护。
      if ((current ?? 1) !== number || (!next && state.last) || (current === null && next))
        throw new SourceError('parse_changed', '乐鑫官网分页导航不完整。');
      if (next) checkListUrl(next, channel, number + 1);
      // 恰满一页时，缺少分页器不能区分末页与导航丢失。保留已读职位，禁止推断下架。
      ambiguousEnd = current === null && records.length === pageSize;
      const step = boundary.advance(
        records.map((row) => row.share),
        pageSize,
        !!next,
      );
      if (step === 'invalid_page_boundary' || step === 'pagination_not_advanced') {
        reason = step;
        break;
      }
      if (number === 1) expected = total;
      else changed ||= total !== expected;
      returned += records.length;
      const batch = { page: number, records, total, url: address, capturedAt: Date.now() };
      if (request.onPage) await request.onPage(batch);
      else pages.push(batch);
      if (!next) {
        reason = null;
        break;
      }
      address = next;
    }
    return {
      pages,
      coverage: reason ? 'partial' : 'complete',
      diagnostics: {
        reason,
        retryable: false,
        expectedCount: expected,
        totalChanged: changed,
        recheckedPages: reset ? [1] : [],
        absenceReliable:
          !reason && !changed && !ambiguousEnd && expected === returned && returned > 0,
      },
    };
  } catch (error) {
    if (error instanceof SourceError) throw error;
    if (
      signal.aborted ||
      page.isClosed() ||
      (error instanceof Error && /Timeout|net::ERR_/iu.test(error.message))
    )
      throw new SourceError('temporary', '乐鑫招聘页面请求中断。', { cause: error });
    throw error;
  } finally {
    signal.removeEventListener('abort', close);
    close();
  }
};
