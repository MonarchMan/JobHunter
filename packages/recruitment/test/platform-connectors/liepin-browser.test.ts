import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { observePlatformRequests } from '../../src/platform/application/platform-requests.js';
import { observePlatformMetrics } from '../../src/platform/application/platform-metrics.js';
import { LiepinBrowserNavigation } from '../../src/platform/connectors/liepin/liepin-browser.js';
import { PlatformRequestPacer } from '../../src/platform/connectors/browser/request-pacing.js';

// 合成详情页只跳过发请求前的随机节流，保留浏览器事件的时序及中转观察时限。
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn(() => Promise.resolve()) }));
const detail = 'https://www.liepin.com/job/1980000001.shtml';
const intermediary = 'https://www.liepin.com/other?token=fixture-secret';
const sms = 'https://safe.liepin.com/v/intercept/verifySms/?token=fixture-secret';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it.each([true, false])('猎聘布局探测后点击成功=%s，按实际动作计数', async (clicked) => {
  const call = vi
    .fn()
    .mockResolvedValueOnce({ result: { value: 'button' } })
    .mockResolvedValueOnce({ result: { value: clicked ? 'button' : false } });
  const sent = vi.fn();
  const list = { endpoint: 'https://api-c.liepin.com/search', keyword: '测试', page: 1 };
  const browser = new LiepinBrowserNavigation({
    sessionId: 'list',
    call,
    pacer: new PlatformRequestPacer(),
  });
  const result = observePlatformRequests(sent, () =>
    browser.read('https://www.liepin.com/zhaopin/', new AbortController().signal, list),
  );
  const failed = expect(result).rejects.toMatchObject({
    reason: clicked ? 'browser_request_failed' : 'liepin_pagination_control',
  });
  await vi.advanceTimersByTimeAsync(0);
  if (clicked) {
    const postData = JSON.stringify({
      data: { mainSearchPcConditionForm: { key: list.keyword, currentPage: list.page } },
    });
    browser.accept({
      sessionId: 'list',
      method: 'Network.requestWillBeSent',
      params: { requestId: 'next', request: { url: list.endpoint, method: 'POST', postData } },
    });
    browser.accept({
      sessionId: 'list',
      method: 'Network.loadingFailed',
      params: { requestId: 'next' },
    });
  }
  await failed;
  expect(call).toHaveBeenCalledTimes(2);
  expect(sent.mock.calls).toEqual(clicked ? [['list']] : []);
});

it('猎聘详情的随机等待不占全局许可，发起导航后持有至正文读取完成', async () => {
  const waiting = Promise.withResolvers<undefined>();
  vi.mocked(delay).mockReturnValueOnce(waiting.promise);
  const steps: string[] = [];
  const browser = new LiepinBrowserNavigation({
    sessionId: 'detail',
    pacer: new PlatformRequestPacer(0, Date.now, {
      async run(_signal, operation) {
        steps.push('acquire');
        try {
          return await operation();
        } finally {
          steps.push('release');
        }
      },
    }),
    call(method) {
      steps.push(method);
      return Promise.resolve({ body: 'fixture', base64Encoded: false });
    },
  });
  const metrics = vi.fn();
  const result = observePlatformMetrics(metrics, () =>
    browser.read(detail, new AbortController().signal),
  );
  await vi.advanceTimersByTimeAsync(10_000);
  expect(steps).toEqual([]);
  waiting.resolve(undefined);
  await vi.advanceTimersByTimeAsync(0);
  expect(metrics).toHaveBeenCalledWith({ key: 'pacingMs', elapsed: 10_000 });
  expect(steps).toEqual(['acquire', 'Page.navigate']);
  for (const [method, extra] of [
    ['Network.requestWillBeSent', { type: 'Document', request: { url: detail, method: 'GET' } }],
    ['Network.responseReceived', { response: { status: 200, mimeType: 'text/html' } }],
    ['Network.loadingFinished', {}],
  ] as const)
    browser.accept({ sessionId: 'detail', method, params: { requestId: 'doc', ...extra } });
  expect(await (await result).response.text()).toBe('fixture');
  expect(steps).toEqual(['acquire', 'Page.navigate', 'Network.getResponseBody', 'release']);
});

/** 模拟浏览器已经发出的主文档请求。只允许一次导航，不能主动访问中转页。 */
async function observeDetail(): Promise<{
  result: ReturnType<LiepinBrowserNavigation['read']>;
  event: (method: string, params: unknown, sessionId?: string) => void;
  document: (url: string, status?: number, requestId?: string) => void;
  controller: AbortController;
  browser: LiepinBrowserNavigation;
  methods: string[];
}> {
  const controller = new AbortController();
  const methods: string[] = [];
  const browser = new LiepinBrowserNavigation({
    sessionId: 'detail',
    call: (method) => {
      methods.push(method);
      return Promise.resolve({});
    },
    pacer: new PlatformRequestPacer(),
  });
  const event = (method: string, params: unknown, sessionId = 'detail'): void => {
    browser.accept({ method, sessionId, params });
  };
  const document = (url: string, status?: number, requestId = 'original'): void => {
    event('Network.requestWillBeSent', {
      type: 'Document',
      frameId: 'main',
      requestId,
      request: { url, method: 'GET' },
      ...(status ? { redirectResponse: { status } } : {}),
    });
  };
  const result = browser.read(detail, controller.signal);
  await vi.advanceTimersByTimeAsync(0);
  document(detail);
  return { result, event, document, controller, browser, methods };
}

it.each(['连续重定向', '中转页脚本导航', '主框架落地', '同文档路由'])(
  '猎聘通过%s进入短信验证时保留首跳状态码，不采集中转页',
  async (kind) => {
    const { result, event, document, methods } = await observeDetail();
    document(intermediary, 302);
    if (kind === '连续重定向') document(sms, 307);
    else {
      // 1、中转文档先收到 200 并加载完成，随后可能改用新的浏览器请求 ID。
      event('Network.responseReceived', {
        requestId: 'original',
        response: { status: 200, mimeType: 'text/html' },
      });
      event('Page.frameNavigated', { frame: { id: 'main', url: intermediary } });
      event('Network.loadingFinished', { requestId: 'original' });
      if (kind === '中转页脚本导航') document(sms, undefined, 'new-document');
      if (kind === '主框架落地') event('Page.frameNavigated', { frame: { id: 'main', url: sms } });
      if (kind === '同文档路由')
        event('Page.navigatedWithinDocument', { frameId: 'main', url: sms });
    }
    // 2、无需等到观察期结束，诊断内只保留固定代码。
    await expect(result).rejects.toMatchObject({
      category: 'access_blocked',
      businessCode: null,
      reason: 'verification_required',
      evidence: { httpStatus: 302, verificationMethod: 'sms' },
    });
    expect(JSON.stringify(await result.catch((error: unknown) => error))).not.toContain(
      'fixture-secret',
    );
    expect(methods).toEqual(['Page.navigate']);
    expect(vi.getTimerCount()).toBe(0);
  },
);

it('猎聘未确认的站内跳转不续期，不因其他会话、子框架和资源请求误判为验证', async () => {
  const { result, event, document, methods } = await observeDetail();
  document(intermediary, 302);
  const check = expect(result).rejects.toMatchObject({
    category: 'access_blocked',
    businessCode: null,
    reason: 'redirect_internal_other',
    evidence: { httpStatus: 302 },
  });
  event('Page.frameNavigated', { frame: { id: 'main', url: sms } }, 'another');
  event('Page.frameNavigated', { frame: { id: 'child', url: sms, parentId: 'main' } });
  event('Page.navigatedWithinDocument', { frameId: 'child', url: sms });
  event('Network.requestWillBeSent', {
    type: 'Image',
    frameId: 'main',
    requestId: 'resource',
    request: { url: sms, method: 'GET' },
  });
  await vi.advanceTimersByTimeAsync(2_500);
  document('https://www.liepin.com/another', 301);
  event('Network.loadingFailed', { requestId: 'original' });
  event('Page.frameNavigated', { frame: { id: 'main', url: 'chrome-error://chromewebdata/' } });
  await vi.advanceTimersByTimeAsync(500);
  await check;
  expect(methods).toEqual(['Page.navigate']);
});

it.each([
  ['https://passport.liepin.com/login', 'redirect_login'],
  ['https://safe.liepin.com.evil.test/v/intercept/verifysms', 'redirect_external'],
  ['https://safe.liepin.com/v/intercept/other', 'redirect_challenge'],
])('猎聘中转后进入 %s 时立即终止', async (url, reason) => {
  const { result, document } = await observeDetail();
  document(intermediary, 302);
  document(url, 302);
  await expect(result).rejects.toMatchObject({
    category: 'access_blocked',
    businessCode: null,
    reason,
    evidence: { httpStatus: 302 },
  });
  expect(vi.getTimerCount()).toBe(0);
});

it.each(['主动取消', '断线', '导航超时'])('猎聘中转观察响应%s并清理等待', async (kind) => {
  const deadline = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
  const { result, document, controller, browser } = await observeDetail();
  document(intermediary, 302);
  if (kind === '主动取消') controller.abort();
  if (kind === '断线') browser.disconnect();
  if (kind === '导航超时') deadline.abort();
  await expect(result).rejects.toMatchObject(
    kind === '导航超时'
      ? {
          category: 'access_blocked',
          evidence: { httpStatus: 302 },
          reason: 'redirect_internal_other',
        }
      : { category: 'session_unavailable' },
  );
  expect(vi.getTimerCount()).toBe(0);
});
