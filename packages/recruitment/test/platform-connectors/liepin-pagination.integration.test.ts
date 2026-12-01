import { chromium, type Browser } from 'playwright';
import type * as timers from 'node:timers/promises';
import { beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { LiepinBrowserNavigation } from '../../src/platform/connectors/liepin/liepin-browser.js';
import { PlatformRequestPacer } from '../../src/platform/connectors/browser/request-pacing.js';

// 仅免除虚拟官网导航的等待；请求间隔另由 CDP 时钟用例验证。
vi.mock('node:timers/promises', async (original) => ({
  ...(await original<typeof timers>()),
  setTimeout: () => Promise.resolve(),
}));

const url = 'https://www.liepin.com/zhaopin/?key=fixture';
const nextUrl = url + '&curPage=1';
const endpoint = 'https://api-c.liepin.com/api/com.liepin.searchfront4c.pc-search-job';
const sessionId = 'fixture-search';
let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch();
  return () => browser.close();
});

/** 旧布局以当前页码和按钮可用性控制翻页。 */
function pager(disabled: boolean): string {
  return `<div class="list-pagination-box"><div class="ant-pagination">
    <span class="ant-pagination-item-active" title="1">1</span>
    <span class="ant-pagination-next"><button ${disabled ? 'disabled' : ''}
      onclick="document.body.dataset.clicked='yes'">下一页</button></span></div></div>`;
}

/** 新布局的列表为独立滚动容器，职位行与末尾哨兵均是直接子元素。 */
function list(sentinel: boolean): string {
  return `<div class="job-list-box" style="height:90px;overflow-y:auto">
    <div class="job-list-item" style="height:280px">合成职位</div>
    ${sentinel ? '<div class="job-list-sentinel">继续加载</div>' : ''}</div>`;
}

/** 模拟网页发出的列表请求；故意交错旧页、错词及预期页，检查正文归属。 */
function emitList(
  navigation: LiepinBrowserNavigation,
  id: string,
  key: string,
  page: number,
  loaderId = 'search-document',
): void {
  const request = {
    method: 'POST',
    url: endpoint,
    postData: JSON.stringify({ data: { mainSearchPcConditionForm: { key, currentPage: page } } }),
  };
  for (const [method, extra] of [
    ['Network.requestWillBeSent', { request }],
    ['Network.responseReceived', { response: { status: 200, mimeType: 'application/json' } }],
    ['Network.loadingFinished', {}],
  ] as const) {
    navigation.accept({ sessionId, method, params: { requestId: id, loaderId, ...extra } });
  }
}

it.each([
  ['原分页按钮', pager(false) + list(true), 'click'],
  ['带哨兵的列表', list(true), 'navigate'],
  ['列表缺少哨兵', list(false), 'reject'],
  ['列表缺少职位卡', list(true).replace('job-list-item', 'placeholder'), 'reject'],
  ['列表不唯一', list(true) + list(true), 'reject'],
  ['旧按钮禁用', pager(true) + list(true), 'reject'],
] as const)('在离线 Chromium 验证%s的翻页行为', async (_label, markup, action) => {
  // 1、在隔离浏览器中拦截所有请求，只在预期搜索地址提供本地合成 HTML。
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
  try {
    await context.route('**/*', (route) =>
      route.request().url() === url
        ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: markup })
        : route.abort(),
    );
    const page = await context.newPage();
    await page.goto(url);
    const cdp = await context.newCDPSession(page);
    const bodies: string[] = [];
    const addresses: string[] = [];
    const navigation = new LiepinBrowserNavigation({
      sessionId,
      pacer: new PlatformRequestPacer(),
      async call(method, params) {
        // 2、把生产翻页表达式交给真实 DOM 执行；协议事件使用不含账号的合成输入。
        if (method === 'Runtime.evaluate') {
          const { expression } = z.object({ expression: z.string() }).parse(params);
          const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
          if ((await page.locator('body').getAttribute('data-clicked')) === 'yes') {
            emitList(navigation, 'old-page', 'fixture', 0);
            emitList(navigation, 'other-search', 'other', 1);
            emitList(navigation, 'requested-page', 'fixture', 1);
          }
          return result;
        }
        if (method === 'Page.navigate') {
          const address = z.object({ url: z.string() }).parse(params).url;
          addresses.push(address);
          // 2.a、先投递旧文档的同词同页，再投递导航产生的新文档和列表响应。
          emitList(navigation, 'before-document', 'fixture', 1, 'old-document');
          navigation.accept({
            sessionId,
            method: 'Network.requestWillBeSent',
            params: {
              requestId: 'search-document',
              loaderId: 'search-document',
              type: 'Document',
              request: { method: 'GET', url: address },
            },
          });
          emitList(navigation, 'wrong-document', 'fixture', 1, 'old-document');
          emitList(navigation, 'old-page', 'fixture', 0);
          emitList(navigation, 'other-search', 'other', 1);
          emitList(navigation, 'requested-page', 'fixture', 1);
          return { loaderId: 'search-document' };
        }
        if (method !== 'Network.getResponseBody') throw new Error('Unexpected browser command');
        const { requestId } = z.object({ requestId: z.string() }).parse(params);
        bodies.push(requestId);
        return { body: JSON.stringify({ page: requestId }), base64Encoded: false };
      },
    });
    const result = navigation.read(url, new AbortController().signal, {
      endpoint,
      keyword: 'fixture',
      page: 1,
    });
    // 3、旧布局只点击，现代布局只导航；无效布局不发下一页请求。
    if (action === 'reject') {
      await expect(result).rejects.toMatchObject({ reason: 'liepin_pagination_control' });
    } else {
      expect(await (await result).response.json()).toEqual({ page: 'requested-page' });
      expect(bodies).toEqual(['requested-page']);
    }
    expect(await page.locator('body').getAttribute('data-clicked')).toBe(
      action === 'click' ? 'yes' : null,
    );
    expect(addresses).toEqual(action === 'navigate' ? [nextUrl] : []);
    expect(
      await page.evaluate(
        "[...document.querySelectorAll('.job-list-box')].filter(list => list.scrollTop > 0 && list.scrollTop + list.clientHeight >= list.scrollHeight).length",
      ),
    ).toBe(0);
  } finally {
    await context.close();
  }
});

it.each([1, 0] as const)(
  '在原搜索标签导航到第二页，校验新文档实际请求的页码 %i',
  async (sitePage) => {
    const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
    const detailUrl = 'https://www.liepin.com/job/123456.shtml';
    const conditions = { key: 'fixture', currentPage: 1 };
    const body = JSON.stringify({ data: { mainSearchPcConditionForm: conditions } });
    const documents: string[] = [];
    const searchPosts: unknown[] = [];
    const listRequestIds = new Set<string>();
    try {
      // 1、在隔离来源提供两个标签页。第二页文档加载时由网站脚本发出请求，另测官网仍返回首页。
      const markup =
        list(true) +
        `<script>
      const box = document.querySelector('.job-list-box');
      const requested = new URL(location.href).searchParams;
      const key = requested.get('key');
      const currentPage = ${sitePage === 0 ? '0' : "Number(requested.get('curPage'))"};
      fetch(${JSON.stringify(endpoint)}, {
        method: 'POST', body: JSON.stringify({data:{mainSearchPcConditionForm:{key,currentPage}}})
      }).then(response => response.json()).then(result => { box.dataset.page = result.page; });
    </script>`;
      await context.route('**/*', (route) => {
        const request = route.request();
        if (request.url() === url)
          return route.fulfill({ contentType: 'text/html; charset=utf-8', body: list(true) });
        if (request.url() === detailUrl)
          return route.fulfill({
            contentType: 'text/html; charset=utf-8',
            body: '<p>独立详情页</p>',
          });
        if (request.url() === nextUrl) {
          documents.push(request.url());
          return route.fulfill({ contentType: 'text/html; charset=utf-8', body: markup });
        }
        if (request.url() !== endpoint || request.method() !== 'POST') return route.abort();
        const source = request.frame().url() === nextUrl ? 'search' : 'detail';
        if (source === 'search') searchPosts.push(request.postDataJSON());
        return route.fulfill({
          headers: { 'Access-Control-Allow-Origin': '*' },
          json: { source, page: source === 'search' ? sitePage : 1 },
        });
      });
      const searchPage = await context.newPage();
      await searchPage.goto(url);
      const detailPage = await context.newPage();
      await detailPage.goto(detailUrl);
      const searchCdp = await context.newCDPSession(searchPage);
      const detailCdp = await context.newCDPSession(detailPage);
      let listBodyReads = 0;
      const navigation = new LiepinBrowserNavigation({
        sessionId,
        pacer: new PlatformRequestPacer(),
        async call(method, params) {
          if (method === 'Network.getResponseBody') {
            const request = z.object({ requestId: z.string() }).parse(params);
            if (listRequestIds.has(request.requestId)) listBodyReads++;
            return searchCdp.send(method, request);
          }
          if (method === 'Runtime.evaluate') {
            const { expression } = z.object({ expression: z.string() }).parse(params);
            return searchCdp.send(method, { expression, returnByValue: true });
          }
          if (method !== 'Page.navigate') throw new Error('意外的 CDP 命令');
          // 2、让详情页先发出同词同页请求，再在原搜索标签中执行真实普通导航。
          await detailPage.evaluate(
            async ({ endpoint, body }) => {
              const response = await fetch(endpoint, { method: 'POST', body });
              await response.text();
            },
            { endpoint, body },
          );
          return searchCdp.send(method, z.object({ url: z.string() }).parse(params));
        },
      });
      // 3、仅包装 Playwright 已按会话分发的原生 CDP 事件，正文由实际的 loadingFinished 触发读取。
      for (const [cdp, id] of [
        [searchCdp, sessionId],
        [detailCdp, 'fixture-detail'],
      ] as const) {
        for (const method of [
          'Network.requestWillBeSent',
          'Network.responseReceived',
          'Network.loadingFinished',
          'Network.loadingFailed',
        ] as const)
          cdp.on(method, (params: unknown) => {
            navigation.accept({ sessionId: id, method, params });
          });
        await cdp.send('Network.enable');
      }
      searchCdp.on('Network.requestWillBeSent', ({ requestId, request }) => {
        if (request.url === endpoint && request.method === 'POST') listRequestIds.add(requestId);
      });
      const controller = new AbortController();
      const read = navigation.read(url, controller.signal, {
        endpoint,
        keyword: 'fixture',
        page: 1,
      });
      // 4、等网站实际消费了响应后核对结果；错误页码应持续等待，取消用于有界结束负例。
      const assertResult =
        sitePage === 1
          ? expect(read.then(({ response }) => response.json())).resolves.toEqual({
              source: 'search',
              page: 1,
            })
          : expect(read).rejects.toMatchObject({
              category: 'parse_changed',
              reason: 'list_pagination',
            });
      await Promise.all([
        assertResult,
        (async () => {
          await expect
            .poll(() => searchPage.locator('.job-list-box').getAttribute('data-page'))
            .toBe(String(sitePage));
          if (sitePage === 0) controller.abort();
        })(),
      ]);
      expect(documents).toEqual([nextUrl]);
      expect(searchPosts).toEqual([
        { data: { mainSearchPcConditionForm: { key: 'fixture', currentPage: sitePage } } },
      ]);
      expect(listBodyReads).toBe(sitePage === 1 ? 1 : 0);
      expect(searchPage.url()).toBe(nextUrl);
      expect(detailPage.url()).toBe(detailUrl);
    } finally {
      await context.close();
    }
  },
);
