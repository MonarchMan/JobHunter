import { setTimeout as delay } from 'node:timers/promises';
import type { Page } from 'playwright';
import { z } from 'zod';
import {
  SourceError,
  type SourcePageCollection,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { xymDetail, xymSummary } from './xym.js';
import { runBrowserRequest } from '../browser/collector.js';

/** 前程无忧网申公开搜索组件以累计列表显示岗位，以 loaded 表示已到末页。 */
interface ProjectList {
  singlePageLoaded: boolean;
  loaded: boolean;
  listData: unknown[];
  getMore(): void;
}
/** 页面已经挂载的公开搜索组件。 */
interface ListElement {
  __vue__: ProjectList;
}
/** 详情组件加载完成后提供网申岗位数据。 */
interface DetailElement {
  __vue__: { condata: unknown };
}

/** 读取网页正常加载后的公开职位数据，翻页使用网页自己的“加载更多”，详情逐条校验。 */
export async function collectXymCampus(
  page: Page,
  request: SourcePageCollectionRequest,
): Promise<SourcePageCollection> {
  const url = new URL(request.url);
  const project = new URLSearchParams(url.hash.split('?')[1]).get('id');
  if (
    url.origin !== 'https://xym.51job.com' ||
    url.pathname !== '/wechat/vuectmjobs/' ||
    !project ||
    !z.uuid().safeParse(project).success ||
    url.hash !== '#/search?id=' + project ||
    request.listEndpointPath !== '/VueData/Jobs.ashx'
  )
    throw new SourceError('invalid_config', 'Campus project URL differs.');
  const signal = AbortSignal.any([
    request.signal,
    AbortSignal.timeout(request.operationTimeoutMs ?? request.timeoutMs),
  ]);
  const close = (): void => {
    void page.close().catch(() => undefined);
  };
  signal.addEventListener('abort', close, { once: true });
  const options = { timeout: request.timeoutMs };
  const isList = (responseUrl: string): boolean =>
    responseUrl === url.origin + request.listEndpointPath + '?func=getjobslistbyarea';
  try {
    signal.throwIfAborted();
    const list = page.locator('.hire-search');
    const rows = new Map<string, z.infer<typeof xymSummary>>();
    let previousCount = 0;
    let duplicateIds = 0;
    let expected = 0;
    let pageNumber = 1;
    // 1、复用搜索组件的筛选和翻页。区分业务成功的空集合、页面结构变化和验证跳转。
    for (; ; pageNumber++) {
      if (pageNumber > request.maximumPages)
        throw new SourceError('parse_changed', 'Campus project pagination exceeds limit.');
      if (pageNumber > 1) await delay(1000, undefined, { signal });
      const body = await runBrowserRequest(request, signal, async () => {
        const [response] = await Promise.all([
          page.waitForResponse((reply) => isList(reply.url()), options),
          pageNumber === 1
            ? page.goto(request.url, { ...options, waitUntil: 'domcontentloaded' })
            : list.evaluate((element) => {
                (element as unknown as ListElement).__vue__.getMore();
              }),
        ]);
        if (response.status() === 403 || response.status() === 429 || page.url() !== request.url)
          throw new SourceError('access_blocked', 'Campus project access restricted.');
        const text = await response.text();
        if (
          !response.ok() ||
          Buffer.byteLength(text) > request.maximumResponseBytes ||
          !/^\s*\{\s*status\s*:\s*'ok'\s*,\s*data\s*:/.test(text)
        )
          throw new SourceError(
            'parse_changed',
            'Campus project did not return a successful list.',
          );
        return text;
      });
      // 页码和总量来自公开响应，职位正文由页面已解析的数据提供，不执行响应文本。
      const index = /\bpageindex:\s*(\d+)/i.exec(body);
      const count = /\brecordcount:\s*(\d+)\s*,\s*records:/i.exec(body);
      if (!index || !count || Number(index[1]) !== pageNumber)
        throw new SourceError('parse_changed', 'Campus project list page differs.');
      expected = Number(count[1]);
      await page.waitForFunction(
        (node) => (node as unknown as ListElement).__vue__.singlePageLoaded,
        await list.elementHandle(options),
        options,
      );
      const state = await list.evaluate((element) => {
        const view = (element as unknown as ListElement).__vue__;
        return { items: view.listData, finished: view.loaded };
      });
      const summaries = z.array(xymSummary).parse(state.items);
      if (
        summaries.length < previousCount ||
        (summaries.length === previousCount && !state.finished)
      )
        throw new SourceError('parse_changed', 'Campus project list made no progress.');
      for (const row of summaries.slice(previousCount)) {
        if (rows.has(row.JobID)) duplicateIds++;
        else rows.set(row.JobID, row);
      }
      previousCount = summaries.length;
      if (state.finished || request.probe) break;
    }
    // 2、逐条访问官网可分享的详情地址，并比对同一条记录的两个稳定 ID。
    const records = [];
    for (const summary of rows.values()) {
      if (request.probe && records.length) break;
      await delay(1000, undefined, { signal });
      const target = request.url.replace('#/search?', '#/detail?') + '&JobID=' + summary.JobID;
      // 详情组件只在首次挂载时读取 JobID；连续切换哈希参数不会刷新职位正文。
      if (records.length) await page.goto('about:blank', options);
      const detailElement = page.locator('.detail');
      await runBrowserRequest(request, signal, async () => {
        await page.goto(target, { ...options, waitUntil: 'domcontentloaded' });
        if (page.url() !== target)
          throw new SourceError('access_blocked', 'Campus project left its detail page.');
        await page.waitForFunction(
          ({ node, id }) => {
            const detail = (node as unknown as DetailElement).__vue__.condata as
              { JobID?: string } | undefined;
            return detail?.JobID === id;
          },
          { node: await detailElement.elementHandle(options), id: summary.JobID },
          options,
        );
      });
      const row = xymDetail.parse(
        await detailElement.evaluate(
          (element) => (element as unknown as DetailElement).__vue__.condata,
        ),
      );
      if (row.eHireJobID !== summary.eHireJobID || row.CjobName !== summary.CjobName)
        throw new SourceError('parse_changed', 'Campus project detail identity differs.');
      records.push(row);
    }
    return {
      coverage: 'complete',
      pages: [{ page: 1, url: request.url, records, total: expected, capturedAt: Date.now() }],
      diagnostics: {
        reason: null,
        retryable: false,
        absenceReliable: records.length === expected && !duplicateIds,
        expectedCount: expected,
        discoveredCount: records.length,
        duplicateIds,
      },
    };
  } finally {
    signal.removeEventListener('abort', close);
  }
}
