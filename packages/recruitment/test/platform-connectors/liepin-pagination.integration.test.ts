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
const endpoint = 'https://api-c.liepin.com/api/com.liepin.searchfront4c.pc-search-job';
const sessionId = 'fixture-search';
let browser: Browser;

// 真实浏览器启动与返回的清理函数共用 hook 预算，Windows 退出可能超过默认 30 秒。
beforeAll(async () => {
  browser = await chromium.launch();
  return () => browser.close();
}, 120_000);

it('离线 Chromium 在详情 302 后由中转文档发起短信验证导航，采集器只导航一次', async () => {
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
  const detail = 'https://www.liepin.com/job/1980000001.shtml';
  const intermediary = 'https://www.liepin.com/other';
  const sms = 'https://safe.liepin.com/v/intercept/verifysms';
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const commands: string[] = [];
    const navigation = new LiepinBrowserNavigation({
      sessionId,
      pacer: new PlatformRequestPacer(),
      call(method, params) {
        commands.push(method);
        if (method !== 'Page.navigate') throw new Error('不应读取中转页正文或主动检查页面');
        return cdp.send(method, z.object({ url: z.literal(detail) }).parse(params));
      },
    });
    // 1、让浏览器自行处理服务器 302 和中转页脚本，所有文档均由离线拦截器提供。
    const requests: string[] = [];
    cdp.on('Fetch.requestPaused', ({ requestId, request }) => {
      requests.push(request.url);
      const html =
        request.url === intermediary
          ? `<script>location.replace(${JSON.stringify(sms)})</script>`
          : '<title>安全中心-风险提示</title>';
      void cdp.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: request.url === detail ? 302 : 200,
        responseHeaders: [
          request.url === detail
            ? { name: 'Location', value: intermediary }
            : { name: 'Content-Type', value: 'text/html; charset=utf-8' },
        ],
        body: request.url === detail ? '' : Buffer.from(html).toString('base64'),
      });
    });
    // 2、转发真实 CDP 事件，确保加载完成事件不会让中转文档被当作职位。
    for (const method of [
      'Network.requestWillBeSent',
      'Network.responseReceived',
      'Network.loadingFinished',
      'Network.loadingFailed',
      'Page.frameNavigated',
    ] as const)
      cdp.on(method, (params: unknown) => {
        navigation.accept({ sessionId, method, params });
      });
    await cdp.send('Network.enable');
    await cdp.send('Page.enable');
    await cdp.send('Fetch.enable', { patterns: [{ resourceType: 'Document' }] });
    await expect(navigation.read(detail, new AbortController().signal)).rejects.toMatchObject({
      category: 'access_blocked',
      businessCode: null,
      reason: 'verification_required',
      evidence: { httpStatus: 302, verificationMethod: 'sms' },
    });
    await page.waitForURL(sms, { timeout: 5_000 });
    expect(requests).toEqual([detail, intermediary, sms]);
    expect(commands).toEqual(['Page.navigate']);
  } finally {
    await context.close();
  }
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

/** 分栏布局仅保留职位卡和空占位的结构，构建生成的类名没有稳定含义。 */
function splitList(tail = '<div class="generated" style="height:1px"></div>'): string {
  return `<main class="search-jobs-redesign-split">
    <div class="job-list-box" style="height:90px;overflow-y:auto">
      <div class="job-list-item" style="height:280px">合成职位</div>
      ${tail}
    </div>
  </main>`;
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
  ['带哨兵的列表', list(true), 'scroll'],
  ['分栏列表末尾无固定类名的哨兵', splitList(), 'scroll'],
  ['分栏列表哨兵缺失', splitList(''), 'sentinel'],
  ['分栏列表尾部有多个占位', splitList('<div style="height:1px"></div>'.repeat(2)), 'sentinel'],
  ['分栏列表尾部是普通提示', splitList('<div style="height:1px">结束</div>'), 'sentinel'],
  ['分栏列表尾部有交互元素', splitList('<div style="height:1px"><a></a></div>'), 'sentinel'],
  ['其他布局的空占位', splitList().replace('search-jobs-redesign-split', 'other'), 'sentinel'],
  ['整个列表已经容纳在视口内', list(true).replace('280px', '10px'), 'reject'],
  ['列表缺少哨兵', list(false), 'sentinel'],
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
    const navigation = new LiepinBrowserNavigation({
      sessionId,
      pacer: new PlatformRequestPacer(),
      async call(method, params) {
        // 2、把生产翻页表达式交给真实 DOM 执行；协议事件使用不含账号的合成输入。
        if (method === 'Runtime.evaluate') {
          const { expression } = z.object({ expression: z.string() }).parse(params);
          const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
          const scrolled = await page
            .locator('.job-list-box')
            .evaluateAll((boxes) => boxes.some((box) => box.scrollTop > 0));
          if (scrolled || (await page.locator('body').getAttribute('data-clicked')) === 'yes') {
            if (scrolled) emitList(navigation, 'wrong-document', 'fixture', 1, 'old-document');
            emitList(navigation, 'old-page', 'fixture', 0);
            emitList(navigation, 'other-search', 'other', 1);
            emitList(navigation, 'requested-page', 'fixture', 1);
          }
          return result;
        }
        if (method === 'Page.getFrameTree')
          return { frameTree: { frame: { loaderId: 'search-document' } } };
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
    // 3、两种布局只触发对应动作，搜索文档和整个页面的滚动位置保持原样。
    if (action === 'reject' || action === 'sentinel') {
      await expect(result).rejects.toMatchObject({
        reason: action === 'sentinel' ? 'liepin_pagination_sentinel' : 'liepin_pagination_control',
      });
      expect(bodies).toEqual([]);
    } else {
      expect(await (await result).response.json()).toEqual({ page: 'requested-page' });
      expect(bodies).toEqual(['requested-page']);
    }
    expect(await page.locator('body').getAttribute('data-clicked')).toBe(
      action === 'click' ? 'yes' : null,
    );
    expect(page.url()).toBe(url);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(
      await page.evaluate(
        "[...document.querySelectorAll('.job-list-box')].filter(list => list.scrollTop > 0 && list.scrollTop + list.clientHeight >= list.scrollHeight).length",
      ),
    ).toBe(action === 'scroll' ? 1 : 0);
  } finally {
    await context.close();
  }
});

it('隐藏列表连续滚动时，先让官网观察到上批追加，再触发下一次相交', async (test) => {
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
  test.onTestFinished(() => context.close());
  await context.route('**/*', (route) =>
    route.fulfill({ contentType: 'text/html', body: splitList() }),
  );
  const page = await context.newPage();
  await page.goto(url);
  // 1、离线页面固定为后台状态，滚动及追加后的几何位置由 Chromium 计算。
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true });
  });
  const cdp = await context.newCDPSession(page);
  const box = page.locator('.job-list-box');
  const events: string[] = [];
  let pageIndex = 0;
  let intersecting = false;
  const navigation = new LiepinBrowserNavigation({
    sessionId,
    pacer: new PlatformRequestPacer(),
    async call(method, params) {
      if (method === 'Runtime.evaluate') {
        const { expression } = z.object({ expression: z.string() }).parse(params);
        const before = await box.evaluate((node) => node.scrollTop);
        const result = await cdp.send(method, { expression, returnByValue: true });
        const after = await box.evaluate((node) => node.scrollTop);
        events.push(after > before ? 'scroll' : 'detect');
        return result;
      }
      if (method === 'Page.getFrameTree')
        return { frameTree: { frame: { loaderId: 'search-document' } } };
      if (method === 'Page.captureScreenshot') {
        expect(params).toEqual({
          clip: { x: 0, y: 0, width: 1, height: 1, scale: 1 },
          captureBeyondViewport: false,
        });
        events.push('frame');
        // 2、模拟后台页面只在绘制时刷新相交状态，哨兵重新进入视口后才追加一页。
        const atEnd = await box.evaluate(
          (node) => node.scrollTop + node.clientHeight >= node.scrollHeight,
        );
        if (atEnd && !intersecting) {
          await box.evaluate((node) => {
            const card = node.querySelector('.job-list-item');
            if (card) node.insertBefore(card.cloneNode(true), node.lastElementChild);
          });
          pageIndex++;
          emitList(navigation, String(pageIndex), 'fixture', pageIndex);
        }
        intersecting = atEnd;
        return {};
      }
      if (method === 'Network.getResponseBody')
        return { body: JSON.stringify({ pageIndex }), base64Encoded: false };
      throw new Error('隐藏列表不得激活窗口或发起额外导航');
    },
  });
  // 3、第一批追加后，必须在第二次滚动之前完成一次独立绘制。
  for (const index of [1, 2]) {
    const result = await navigation.read(url, AbortSignal.timeout(2000), {
      endpoint,
      keyword: 'fixture',
      page: index,
    });
    expect(await result.response.json()).toEqual({ pageIndex: index });
  }
  expect(events).toEqual(['detect', 'scroll', 'frame', 'detect', 'frame', 'scroll', 'frame']);
});

it('处理详情期间列表已跳转至短信验证页时，续页立即停止并保留验证原因', async () => {
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
  try {
    await context.route('**/*', (route) =>
      route.fulfill({ contentType: 'text/html', body: splitList() }),
    );
    const page = await context.newPage();
    await page.goto('https://safe.liepin.com/v/intercept/verifysms?from=fixture');
    const cdp = await context.newCDPSession(page);
    const navigation = new LiepinBrowserNavigation({
      sessionId,
      pacer: new PlatformRequestPacer(),
      async call(method, params) {
        if (method !== 'Runtime.evaluate') throw new Error('不得继续尝试翻页');
        const { expression } = z.object({ expression: z.string() }).parse(params);
        const result = await cdp.send(method, { expression, returnByValue: true });
        expect(JSON.stringify(result)).not.toContain('from=fixture');
        return result;
      },
    });
    await expect(
      navigation.read(url, new AbortController().signal, { endpoint, keyword: 'fixture', page: 1 }),
    ).rejects.toMatchObject({
      category: 'access_blocked',
      reason: 'verification_required',
      evidence: { verificationMethod: 'sms' },
    });
  } finally {
    await context.close();
  }
});

it.each([1, 0] as const)(
  '在原搜索标签只滚动职位列表到哨兵，隔离详情页响应，并校验官网实际请求的页码 %i',
  async (sitePage) => {
    const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
    const detailUrl = 'https://www.liepin.com/job/123456.shtml';
    const conditions = { key: 'fixture', currentPage: 1 };
    const body = JSON.stringify({ data: { mainSearchPcConditionForm: conditions } });
    const documents: string[] = [];
    const searchPosts: unknown[] = [];
    const listRequestIds = new Set<string>();
    try {
      // 1、在隔离来源提供两个标签页；只有哨兵滚入职位列表视口后官网才发出请求。
      const markup =
        splitList() +
        `<script>
      const box = document.querySelector('.job-list-box');
      const watcher = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        watcher.disconnect();
        const key = new URL(location.href).searchParams.get('key');
        fetch(${JSON.stringify(endpoint)}, {
          method: 'POST', body: JSON.stringify({data:{mainSearchPcConditionForm:{key,currentPage:${String(sitePage)}}}})
        }).then(response => response.json()).then(result => { box.dataset.page = result.page; });
      }, {root: box});
      watcher.observe(box.lastElementChild);
    </script>`;
      await context.route('**/*', (route) => {
        const request = route.request();
        if (request.url() === url) {
          documents.push(request.url());
          return route.fulfill({ contentType: 'text/html; charset=utf-8', body: markup });
        }
        if (request.url() === detailUrl)
          return route.fulfill({
            contentType: 'text/html; charset=utf-8',
            body: '<p>独立详情页</p>',
          });
        if (request.url() !== endpoint || request.method() !== 'POST') return route.abort();
        const source = request.frame().url() === url ? 'search' : 'detail';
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
      let evaluations = 0;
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
            // 2、让详情页先发同词同页请求，验证原列表只读取自己文档的响应。
            if (++evaluations === 2) {
              await detailPage.evaluate(
                async ({ endpoint, body }) => {
                  const response = await fetch(endpoint, { method: 'POST', body });
                  await response.text();
                },
                { endpoint, body },
              );
            }
            return searchCdp.send(method, { expression, returnByValue: true });
          }
          if (method === 'Page.getFrameTree') return searchCdp.send(method);
          throw new Error('意外的 CDP 命令');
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
      expect(evaluations).toBe(2);
      expect(documents).toEqual([url]);
      expect(searchPosts).toEqual([
        { data: { mainSearchPcConditionForm: { key: 'fixture', currentPage: sitePage } } },
      ]);
      expect(listBodyReads).toBe(sitePage === 1 ? 1 : 0);
      expect(searchPage.url()).toBe(url);
      expect(detailPage.url()).toBe(detailUrl);
    } finally {
      await context.close();
    }
  },
);
