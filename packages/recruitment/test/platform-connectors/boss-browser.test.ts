import { describe, afterEach, expect, it, vi, type Mock, beforeEach } from 'vitest';
import { AsyncSemaphore } from '@jobhunter/common/tasks';
import { observePlatformRequests } from '../../src/platform/application/platform-requests.js';
import { PlatformRequestPacer } from '../../src/platform/connectors/browser/request-pacing.js';
import { PlatformError, type PlatformJobDetail } from '@jobhunter/recruitment/platform-contracts';
import { BossBrowserSession } from '../../src/platform/connectors/boss/boss-browser.js';
import type { BossPageState } from '../../src/platform/connectors/boss/boss-page-state.js';
import { BossPageLifecycle } from '../../src/platform/connectors/boss/boss-page-lifecycle.js';

const listUrl = 'https://www.zhipin.com/wapi/zpgeek/pc/recommend/job/list.json?page=1&city=1';
const detailUrl = 'https://www.zhipin.com/wapi/zpgeek/job/detail.json?securityId=private-a';
const row = {
  encryptJobId: 'a',
  encryptBrandId: 'c',
  securityId: 'private-a',
  jobName: '测试职位',
  brandName: '测试公司',
  cityName: '深圳',
  salaryDesc: '面议',
  jobExperience: '不限',
  jobDegree: '本科',
};
const list = { code: 0, zpData: { hasMore: false, lid: 'test', jobList: [row] } };
const detail = {
  code: 0,
  zpData: { jobInfo: { encryptId: 'a', jobName: '测试职位', postDescription: '负责开发与维护。' } },
};
const signal = (): AbortSignal => new AbortController().signal;

it('专用页首次预期导航允许采集，第二次主框架导航冻结旧批次', async () => {
  const url = 'https://www.zhipin.com/web/geek/jobs';
  const f = fixture(detail, url);
  f.event('Page.frameNavigated', { frame: { url } });
  await f.emit(listUrl, list);
  await expect(f.session.readNext(signal())).resolves.toMatchObject({
    candidates: [{ externalJobId: 'a' }],
  });
  f.event('Page.frameNavigated', { frame: { url } });
  await expect(f.session.readDetail('a', signal())).rejects.toMatchObject({
    category: 'session_unavailable',
  });
  expect(f.clickJob).not.toHaveBeenCalled();
  f.session.disconnect();
});

it('专用页首次跳往非预期页面仍冻结，不操作登录或验证', async () => {
  const f = fixture(detail, 'https://www.zhipin.com/web/geek/jobs');
  f.event('Page.frameNavigated', { frame: { url: 'https://example.com/login' } });
  await expect(f.session.readNext(signal())).rejects.toMatchObject({
    category: 'session_unavailable',
  });
  expect(f.clickJob).not.toHaveBeenCalled();
});

it('详情排队不计入页面超时，取得名额后才点击并等待真实响应', async () => {
  const network = new AsyncSemaphore(1);
  const pacer = new PlatformRequestPacer(0, Date.now, network);
  const f = fixture(detail, undefined, undefined, undefined, false, undefined, pacer);
  await f.emit(listUrl, list);
  await f.session.readNext(signal());
  const hold = Promise.withResolvers<undefined>();
  const active = network.run(signal(), () => hold.promise);
  const timeout = vi.spyOn(AbortSignal, 'timeout');
  const sent = vi.fn();
  const pending = observePlatformRequests(sent, () => f.session.readDetail('a', signal()));
  try {
    await vi.waitFor(() => {
      expect(network.queuedCount).toBe(1);
    });
    expect(f.clickJob).not.toHaveBeenCalled();
    expect(sent).not.toHaveBeenCalled();
    expect(timeout).not.toHaveBeenCalledWith(20_000);
    hold.resolve(undefined);
    await active;
    await expect(pending).resolves.toMatchObject({ externalJobId: 'a' });
    expect(timeout).toHaveBeenCalledWith(20_000);
    expect(f.clickJob).toHaveBeenCalledOnce();
    expect(sent.mock.calls).toEqual([['detail']]);
    expect(network.activeCount).toBe(0);
  } finally {
    hold.resolve(undefined);
    timeout.mockRestore();
    f.session.disconnect();
  }
});

/** 合成所选页面网络事件，不连接真实站点；仅正文读取可调用 CDP。 */
function fixture(
  detailBody: unknown = detail,
  initialNavigationUrl?: string,
  inspectPage?: (signal: AbortSignal) => Promise<BossPageState>,
  loadNext?: (lastJobId: string, signal: AbortSignal) => Promise<void>,
  activateForNext = true,
  searchKeyword?: string,
  pacer?: PlatformRequestPacer,
): {
  session: BossBrowserSession;
  emit: (
    url: string,
    body: unknown,
    status?: number,
    sessionId?: string,
    postData?: string,
  ) => Promise<void>;
  event: (method: string, params: unknown, sessionId?: string) => void;
  call: Mock<
    (
      method: string,
      params: Record<string, unknown>,
    ) => Promise<{ body: string; base64Encoded: boolean }>
  >;
  clickJob: Mock<() => Promise<void>>;
} {
  const bodies = new Map<string, unknown>();
  let ordinal = 0;
  const call = vi.fn((_method: string, params: Record<string, unknown>) =>
    Promise.resolve({
      body: JSON.stringify(bodies.get(String(params.requestId))),
      base64Encoded: false,
    }),
  );
  const clickJob = vi.fn(async () => {
    await emit(detailUrl, detailBody);
  });
  const session = new BossBrowserSession({
    sessionId: 'selected',
    call,
    clickJob,
    ...(pacer ? { pacer } : {}),
    ...(initialNavigationUrl ? { initialNavigationUrl } : {}),
    ...(inspectPage ? { inspectPage } : {}),
    ...(loadNext ? { loadNext } : {}),
    activateForNext,
    ...(searchKeyword ? { searchKeyword } : {}),
  });
  const event = (method: string, params: unknown, sessionId = 'selected'): void => {
    session.accept({ sessionId, method, params });
  };
  /** 完整生命周期先观察请求，再收到响应，最后才允许取正文。 */
  async function emit(
    url: string,
    body: unknown,
    status = 200,
    sessionId = 'selected',
    postData?: string,
  ): Promise<void> {
    const requestId = String(++ordinal);
    bodies.set(requestId, body);
    event(
      'Network.requestWillBeSent',
      {
        requestId,
        request: { url, method: postData ? 'POST' : 'GET', ...(postData ? { postData } : {}) },
      },
      sessionId,
    );
    event('Network.responseReceived', { requestId, response: { url, status } }, sessionId);
    event('Network.loadingFinished', { requestId, encodedDataLength: 100 }, sessionId);
    await Promise.resolve();
    await Promise.resolve();
  }
  return { session, emit, event, call, clickJob };
}

it('搜索只消费匹配关键词的真实 POST JSON，详情仍走正常点击', async () => {
  const f = fixture(detail, undefined, undefined, undefined, false, 'AI应用开发');
  await f.emit(
    'https://www.zhipin.com/wapi/zpgeek/search/joblist.json?_=123',
    list,
    200,
    'selected',
    'page=1&pageSize=15&query=AI应用开发&city=101280600&scene=1',
  );
  expect(await f.session.readNext(signal())).toMatchObject({
    candidates: [{ externalJobId: 'a' }],
  });
  expect(await f.session.readDetail('a', signal())).toMatchObject({
    description: '负责开发与维护。',
  });
  expect(f.clickJob).toHaveBeenCalledOnce();
  f.session.disconnect();
});

it('关键词错配不能消费另一个搜索结果', async () => {
  const f = fixture(detail, undefined, undefined, undefined, false, 'AI应用开发');
  await f.emit(
    'https://www.zhipin.com/wapi/zpgeek/search/joblist.json?_=123',
    list,
    200,
    'selected',
    'page=1&query=Java',
  );
  await expect(f.session.readNext(signal())).rejects.toMatchObject({ reason: 'query_changed' });
  expect(f.clickJob).not.toHaveBeenCalled();
});

it('全匿名页也按原始页尾翻页，达到会话上限后不再触发滚动', async () => {
  const emitPage = (page: number): Promise<void> =>
    f.emit(listUrl.replace('page=1', `page=${String(page)}`), {
      code: 0,
      zpData: {
        hasMore: true,
        lid: 'test',
        jobList: [{ ...row, encryptJobId: String(page), encryptBrandId: '' }],
      },
    });
  const next = vi.fn((last: string) => emitPage(Number(last) + 1));
  const f = fixture(detail, undefined, undefined, next, false);
  await emitPage(1);
  const observe = vi.fn();
  for (let page = 1; page <= 20; page++) {
    const result = await f.session.readNext(signal(), observe);
    expect(result).toMatchObject({ candidates: [], hasMore: true, skippedMissingCompanyId: 1 });
    expect(result.capacityReached).toBe(page === 20 ? true : undefined);
  }
  expect(observe).toHaveBeenCalledTimes(20);
  expect(observe).toHaveBeenLastCalledWith(
    {
      externalJobId: '20',
      title: '测试职位',
      company: '测试公司',
      sourceUrl: 'https://www.zhipin.com/job_detail/20.html',
    },
    1,
    'missing_company',
  );
  await expect(f.session.readNext(signal())).rejects.toMatchObject({
    category: 'session_unavailable',
  });
  expect(next.mock.calls.map(([last]) => last)).toEqual(
    Array.from({ length: 19 }, (_, i) => String(i + 1)),
  );
  expect(f.clickJob).not.toHaveBeenCalled();
  f.session.disconnect();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([true, false])('用户再次获取只加载一次下一批，激活策略=%s', async (activateForNext) => {
  // 1、下一批只在显式 readNext 时由官网模拟返回，禁止后台循环加载。
  const loadNext = vi.fn(async () => {
    await f.emit(listUrl.replace('page=1', 'page=2'), {
      code: 0,
      zpData: {
        hasMore: false,
        lid: 'test',
        jobList: [{ ...row, encryptJobId: 'b', securityId: 'private-b' }],
      },
    });
  });
  const f = fixture(detail, undefined, undefined, loadNext, activateForNext);
  await f.emit(listUrl, { ...list, zpData: { ...list.zpData, hasMore: true } });
  await f.session.readNext(signal());
  expect(loadNext).not.toHaveBeenCalled();
  await f.session.readDetail('a', signal());
  // 2、校验真实页序，不因滚动成功就认定采集成功。
  await expect(f.session.readNext(signal())).resolves.toMatchObject({
    candidates: [{ externalJobId: 'b' }],
    hasMore: false,
  });
  expect(loadNext).toHaveBeenCalledOnce();
  expect(f.call.mock.calls.some(([method]) => method === 'Page.bringToFront')).toBe(
    activateForNext,
  );
  expect(loadNext).toHaveBeenCalledWith('a', expect.any(AbortSignal));
  f.session.disconnect();
});

it('本地未找到职位链接或翻页控件时不虚增请求次数', async () => {
  const sent = vi.fn();
  const item = fixture();
  await item.emit(listUrl, list);
  await item.session.readNext(signal());
  item.clickJob.mockRejectedValueOnce(
    new PlatformError('session_unavailable', null, 'job_link_unavailable'),
  );
  await expect(
    observePlatformRequests(sent, () => item.session.readDetail('a', signal())),
  ).rejects.toMatchObject({ reason: 'job_link_unavailable' });
  const loadNext = vi
    .fn()
    .mockRejectedValueOnce(
      new PlatformError('session_unavailable', null, 'next_page_control_unavailable'),
    );
  const page = fixture(detail, undefined, undefined, loadNext, false);
  await page.emit(listUrl, { ...list, zpData: { ...list.zpData, hasMore: true } });
  await page.session.readNext(signal());
  page.session.discardDetail('a');
  await expect(
    observePlatformRequests(sent, () => page.session.readNext(signal())),
  ).rejects.toMatchObject({ reason: 'next_page_control_unavailable' });
  expect(sent).not.toHaveBeenCalled();
  expect(loadNext).toHaveBeenCalledOnce();
  item.session.disconnect();
  page.session.disconnect();
});

it('翻页已触发但新列表被限流时计一次主动请求', async () => {
  const sent = vi.fn();
  const page = fixture(detail, undefined, undefined, () =>
    page.emit(listUrl.replace('page=1', 'page=2'), list, 429),
  );
  await page.emit(listUrl, { ...list, zpData: { ...list.zpData, hasMore: true } });
  await page.session.readNext(signal());
  page.session.discardDetail('a');
  await expect(
    observePlatformRequests(sent, () => page.session.readNext(signal())),
  ).rejects.toMatchObject({ category: 'rate_limited' });
  expect(sent.mock.calls).toEqual([['list']]);
  page.session.disconnect();
});

it('官网已经返回首条正文时直接复用，不点击且不计为主动请求', async () => {
  const f = fixture();
  const sent = vi.fn();
  try {
    await f.emit(listUrl, list);
    await f.emit(detailUrl, detail);
    const result = await observePlatformRequests(sent, async () => {
      await f.session.readNext(signal());
      return f.session.readDetail('a', signal());
    });
    expect(result.description).toBe('负责开发与维护。');
    expect(f.clickJob).not.toHaveBeenCalled();
    expect(sent).not.toHaveBeenCalled();
  } finally {
    f.session.disconnect();
  }
});

it('激活期间到达的下一批直接消费，不再次滚动', async () => {
  const loadNext = vi.fn();
  const f = fixture(detail, undefined, undefined, loadNext);
  await f.emit(listUrl, { ...list, zpData: { ...list.zpData, hasMore: true } });
  await f.session.readNext(signal());
  await f.session.readDetail('a', signal());
  // 1、模拟激活页唤醒原在后台延迟的官网列表，正文仍走原观察通道。
  f.call.mockImplementationOnce(async (method) => {
    expect(method).toBe('Page.bringToFront');
    await f.emit(listUrl.replace('page=1', 'page=2'), {
      code: 0,
      zpData: {
        hasMore: false,
        lid: 'test',
        jobList: [{ ...row, encryptJobId: 'b', securityId: 'private-b' }],
      },
    });
    return { body: '{}', base64Encoded: false };
  });
  // 2、已有数据不得再触发或计入额外一批。
  const sent = vi.fn();
  await expect(
    observePlatformRequests(sent, () => f.session.readNext(signal())),
  ).resolves.toMatchObject({
    candidates: [{ externalJobId: 'b' }],
  });
  expect(sent).not.toHaveBeenCalled();
  expect(loadNext).not.toHaveBeenCalled();
  f.session.disconnect();
});

/** 将截止计时器一起纳入虚拟时钟，测试不等待真实一分钟。 */
function fakeClock(): void {
  vi.useFakeTimers();
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort();
    }, ms);
    return controller.signal;
  });
}

it('初始化正常同源跳转后页面恢复，保留观察并消费新文档列表', async () => {
  fakeClock();
  const inspect = vi
    .fn<() => Promise<BossPageState>>()
    .mockResolvedValueOnce('loading')
    .mockResolvedValue('ready');
  const f = fixture(detail, 'https://www.zhipin.com/web/geek/jobs', inspect);
  const batch = f.session.readNext(signal());
  f.event('Page.frameNavigated', { frame: { url: 'https://www.zhipin.com/web/geek/jobs' } });
  await f.emit(listUrl, list);
  f.event('Page.frameNavigated', {
    frame: { url: 'https://www.zhipin.com/web/geek/jobs?_security_check=synthetic' },
  });
  await f.emit(listUrl, list);
  await vi.advanceTimersByTimeAsync(1100);
  await expect(batch).resolves.toMatchObject({ candidates: [{ externalJobId: 'a' }] });
  expect(f.clickJob).not.toHaveBeenCalled();
  f.session.disconnect();
});

it.each(['login_required', 'verification_required', 'access_blocked', 'rate_limited'] as const)(
  '连续两次确认 %s 才停止且不点击职位',
  async (state) => {
    fakeClock();
    const inspect = vi.fn(() => Promise.resolve(state));
    const f = fixture(detail, undefined, inspect);
    const assertion = expect(f.session.readNext(signal())).rejects.toMatchObject({ reason: state });
    await vi.advanceTimersByTimeAsync(1100);
    await assertion;
    expect(inspect).toHaveBeenCalledTimes(2);
    expect(f.clickJob).not.toHaveBeenCalled();
  },
);

it.each(['loading', 'ready'] as const)(
  '首批等待 %s 到期有明确诊断，不发职位探测',
  async (state) => {
    fakeClock();
    const f = fixture(detail, undefined, () => Promise.resolve(state));
    const assertion = expect(f.session.readNext(signal())).rejects.toMatchObject({
      reason: state === 'ready' ? 'list_response_timeout' : 'page_not_ready',
    });
    await vi.advanceTimersByTimeAsync(60001);
    await assertion;
    expect(f.call).not.toHaveBeenCalled();
    expect(f.clickJob).not.toHaveBeenCalled();
  },
);

it('旧文档正文迟到不能污染新页或冻结新观察', async () => {
  fakeClock();
  const f = fixture(detail, 'https://www.zhipin.com/web/geek/jobs');
  let complete!: (value: { body: string; base64Encoded: boolean }) => void;
  f.call.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  await f.emit(listUrl, list);
  f.event('Page.frameNavigated', {
    frame: { url: 'https://www.zhipin.com/web/geek/jobs?_security_check=synthetic' },
  });
  await f.emit(listUrl, list);
  complete({ body: JSON.stringify({ code: 37 }), base64Encoded: false });
  await vi.advanceTimersByTimeAsync(1100);
  await expect(f.session.readNext(signal())).resolves.toMatchObject({
    candidates: [{ externalJobId: 'a' }],
  });
  f.session.disconnect();
});

it('观察列表和正常详情，复用校验且不发独立 HTTP，不读取 Cookie', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const f = fixture();
  await f.emit(listUrl, list);
  const batch = await f.session.readNext(signal());
  expect(batch.candidates).toHaveLength(1);
  expect((await f.session.readDetail('a', signal())).description).toBe('负责开发与维护。');
  expect(f.clickJob).toHaveBeenCalledTimes(1);
  expect(f.call.mock.calls.every(([method]) => method === 'Network.getResponseBody')).toBe(true);
  expect(fetcher).not.toHaveBeenCalled();
  expect(await f.session.readNext(signal())).toEqual({ candidates: [], hasMore: false });
  f.session.disconnect();
});

it.each([37, 7])('详情业务码 %s 冻结整批，不自动换 HTTP 或再次点击', async (code) => {
  let now = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const f = fixture({ code });
  await f.emit(listUrl, list);
  await f.session.readNext(signal());
  now += 6000;
  const sent = vi.fn();
  await expect(
    observePlatformRequests(sent, () => f.session.readDetail('a', signal())),
  ).rejects.toMatchObject({ businessCode: code });
  expect(sent.mock.calls).toEqual([['detail']]);
  await expect(f.session.readDetail('a', signal())).rejects.toMatchObject({ businessCode: code });
  expect(f.clickJob).toHaveBeenCalledTimes(1);
});

it('明细等待中取消不会继续点击或接受迟到正文', async () => {
  let now = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const f = fixture();
  const controller = new AbortController();
  f.clickJob.mockImplementation(() => {
    controller.abort();
    return Promise.resolve();
  });
  await f.emit(listUrl, list);
  await f.session.readNext(signal());
  now += 6000;
  await expect(f.session.readDetail('a', controller.signal)).rejects.toMatchObject({
    category: 'session_unavailable',
  });
  await f.emit(detailUrl, detail);
  await expect(f.session.readDetail('a', signal())).rejects.toMatchObject({
    category: 'session_unavailable',
  });
  expect(f.clickJob).toHaveBeenCalledTimes(1);
  expect(f.call).toHaveBeenCalledTimes(1);
});

it.each(['wrong-job', 'empty-body'])('详情 %s 不得入库', async (kind) => {
  let now = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const f = fixture({
    code: 0,
    zpData: {
      jobInfo: {
        ...detail.zpData.jobInfo,
        ...(kind === 'wrong-job' ? { encryptId: 'b' } : { postDescription: '' }),
      },
    },
  });
  await f.emit(listUrl, list);
  await f.session.readNext(signal());
  now += 6000;
  await expect(f.session.readDetail('a', signal())).rejects.toMatchObject({
    category: 'parse_changed',
    reason: kind === 'wrong-job' ? 'detail_job_id' : 'detail_posting_schema',
  });
});

const detailBrand = { encryptBrandId: row.encryptBrandId, brandName: row.brandName };

/** 用合成卡片和同次官网详情事件验证标题差异；不保留真实职位或访问参数。 */
async function readTitledDetail(
  title: string,
  brandComInfo?: typeof detailBrand,
): Promise<PlatformJobDetail> {
  // 1、列表只公布短标题，详情可附带岗位说明与独立的公司身份。
  const f = fixture({
    code: 0,
    zpData: { jobInfo: { ...detail.zpData.jobInfo, jobName: title }, brandComInfo },
  });
  try {
    // 2、经实际浏览器会话解析接口消费本批候选，确保观察到的详情经过相同校验。
    await f.emit(listUrl, list);
    await f.session.readNext(signal());
    return await f.session.readDetail(row.encryptJobId, signal());
  } finally {
    f.session.disconnect();
  }
}

it.each(['测试职位（研发方向）', '测试职位 (研发方向)'])(
  '职位和公司身份相符时保留完整的详情标题 %s',
  async (title) => {
    await expect(readTitledDetail(title, detailBrand)).resolves.toMatchObject({
      title,
      description: detail.zpData.jobInfo.postDescription,
      externalJobId: row.encryptJobId,
      externalCompanyId: row.encryptBrandId,
    });
  },
);

it.each([
  ['测试职位', { ...detailBrand, encryptBrandId: 'other' }, 'detail_company'],
  ['测试职位', { ...detailBrand, brandName: '另一家公司' }, 'detail_company'],
  ['测试职位（研发方向）', undefined, 'detail_company'],
  ['测试职位（研发方向）', { ...detailBrand, encryptBrandId: 'other' }, 'detail_company'],
  ['测试职位（研发方向）', { ...detailBrand, brandName: '另一家公司' }, 'detail_company'],
  ['测试职位主管（研发方向）', detailBrand, 'detail_title'],
  ['测试职位（   ）', detailBrand, 'detail_title'],
  ['测试职位（研发方向)', detailBrand, 'detail_title'],
  ['测试职位（研发方向）（工作地）', detailBrand, 'detail_title'],
] as const)('标题或公司证据不符时拒绝详情 %s', async (title, brand, reason) => {
  await expect(readTitledDetail(title, brand)).rejects.toMatchObject({
    category: 'parse_changed',
    reason,
  });
});

it('忽略其他标签页，首次跳页和过期响应拒绝消费', async () => {
  const f = fixture();
  await f.emit(listUrl, list, 200, 'other');
  expect(f.call).not.toHaveBeenCalled();
  await f.emit(listUrl.replace('page=1', 'page=2'), list);
  await expect(f.session.readNext(signal())).rejects.toMatchObject({ category: 'parse_changed' });
  const g = fixture();
  await g.emit(listUrl, list);
  const later = Date.now() + 121_000;
  vi.spyOn(Date, 'now').mockReturnValue(later);
  await expect(g.session.readNext(signal())).rejects.toMatchObject({ category: 'parse_changed' });
});

it('当前批次未完成时外部新列表使会话失效，不混合查询', async () => {
  const f = fixture();
  await f.emit(listUrl, list);
  await f.session.readNext(signal());
  await f.emit(listUrl.replace('city=1', 'city=2'), list);
  await expect(f.session.readDetail('a', signal())).rejects.toMatchObject({
    category: 'session_unavailable',
  });
  expect(f.clickJob).not.toHaveBeenCalled();
});

it('取消和主页面导航立即停止，不执行后续点击', async () => {
  const f = fixture();
  const controller = new AbortController();
  controller.abort();
  await expect(f.session.readNext(controller.signal)).rejects.toMatchObject({
    category: 'session_unavailable',
  });
  const g = fixture();
  await g.emit(listUrl, list);
  await g.session.readNext(signal());
  g.event('Page.frameNavigated', { frame: { id: 'main' } });
  await expect(g.session.readDetail('a', signal())).rejects.toMatchObject({
    category: 'session_unavailable',
  });
  expect(g.clickJob).not.toHaveBeenCalled();
});

it('正文获取失败、超大响应和 HTTP 限流保持脱敏分类', async () => {
  const f = fixture();
  f.call.mockRejectedValueOnce(new Error('secret-url'));
  await f.emit(listUrl, list);
  await expect(f.session.readNext(signal())).rejects.toMatchObject({
    reason: 'response_body_unavailable',
  });
  const g = fixture();
  await g.emit(listUrl, list, 429);
  await expect(g.session.readNext(signal())).rejects.toMatchObject({
    category: 'rate_limited',
    businessCode: null,
    evidence: { httpStatus: 429 },
  });
  const h = fixture();
  h.call.mockResolvedValueOnce({ body: 'x'.repeat(2 * 1024 * 1024 + 1), base64Encoded: false });
  await h.emit(listUrl, list);
  await expect(h.session.readNext(signal())).rejects.toMatchObject({ category: 'parse_changed' });
});

describe('页面生命周期', () => {
  beforeEach(fakeClock);
  const jobsUrl = 'https://www.zhipin.com/web/geek/jobs';
  const securityUrl = 'https://www.zhipin.com/web/passport/zp/security.html';
  it('同源初始化切换代次，锁定后导航取消在途工作并保留首次原因', async () => {
    const lifecycle = new BossPageLifecycle({ allowInitialNavigation: true });
    lifecycle.navigate(jobsUrl);
    const first = lifecycle.epoch;
    lifecycle.navigate('https://www.zhipin.com/web/geek/jobs?_security_check=fixture');
    expect(lifecycle.epoch).toBe(first + 1);
    expect(() => {
      lifecycle.assertCurrent(first);
    }).toThrow();
    await vi.advanceTimersByTimeAsync(1100);
    expect(await lifecycle.waitReady(signal(), { timeoutMs: 1000 })).toBe(lifecycle.epoch);
    lifecycle.lock();
    lifecycle.navigate(jobsUrl);
    expect(lifecycle.signal.aborted).toBe(true);
    lifecycle.disconnect();
    expect(() => {
      lifecycle.assertCurrent();
    }).toThrow(expect.objectContaining({ reason: 'page_navigated' }));
  });

  it('恢复期间仅允许官网一次安全检查并自然返回职位页', () => {
    const lifecycle = new BossPageLifecycle({ allowInitialNavigation: true });
    lifecycle.navigate(jobsUrl);
    lifecycle.lock();
    const previous = lifecycle.epoch;
    // 1、仅在本次普通点击期间接受官网自己完成的检查路由与返回。
    lifecycle.beginSessionRenewal();
    lifecycle.navigate('https://www.zhipin.com/web/passport/zp/security.html?opaque=fixture');
    lifecycle.navigate(jobsUrl);
    expect(lifecycle.epoch).toBe(previous + 2);
    expect(lifecycle.signal.aborted).toBe(false);
    expect(() => {
      lifecycle.assertCurrent(previous);
    }).toThrow();
    // 2、自然返回后不再容许重复进入检查路由。
    lifecycle.endSessionRenewal();
    lifecycle.navigate(securityUrl);
    expect(() => {
      lifecycle.assertCurrent();
    }).toThrow(
      expect.objectContaining({ category: 'access_blocked', reason: 'verification_required' }),
    );
  });

  it('恢复期间检查页若持续出现人工验证状态则停止等待', async () => {
    const lifecycle = new BossPageLifecycle({
      allowInitialNavigation: true,
      inspectPage: () => Promise.resolve('verification_required'),
    });
    lifecycle.navigate(jobsUrl);
    lifecycle.lock();
    lifecycle.beginSessionRenewal();
    lifecycle.navigate(securityUrl);
    const blocked = expect(
      lifecycle.waitReady(signal(), { timeoutMs: 20_000 }),
    ).rejects.toMatchObject({ category: 'access_blocked', reason: 'verification_required' });
    await vi.advanceTimersByTimeAsync(2_100);
    await blocked;
  });

  it('跨文档迟到的就绪探针被丢弃，需要新文档再次就绪', async () => {
    const inspect = vi
      .fn<() => Promise<BossPageState>>()
      .mockImplementationOnce(() => {
        lifecycle.navigate(jobsUrl);
        return Promise.resolve('verification_required');
      })
      .mockResolvedValue('ready');
    const lifecycle = new BossPageLifecycle({ allowInitialNavigation: true, inspectPage: inspect });
    const pending = lifecycle.waitReady(signal(), { timeoutMs: 60000 });
    await vi.advanceTimersByTimeAsync(1100);
    expect(await pending).toBe(1);
    expect(inspect.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it.each(['cancel', 'disconnect', 'cross_origin'] as const)(
    '等待过程中 %s 立即终止',
    async (mode) => {
      const lifecycle = new BossPageLifecycle({
        allowInitialNavigation: true,
        inspectPage: () => Promise.resolve('loading'),
      });
      const caller = new AbortController();
      const assertion = expect(
        lifecycle.waitReady(caller.signal, { timeoutMs: 60000 }),
      ).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(100);
      if (mode === 'cancel') caller.abort();
      else if (mode === 'disconnect') lifecycle.disconnect();
      else lifecycle.navigate('https://example.com');
      await assertion;
    },
  );

  it('瞬时风险消失不终止，正常页面仍须满足传输的独立就绪条件', async () => {
    const inspect = vi
      .fn<() => Promise<BossPageState>>()
      .mockResolvedValueOnce('verification_required')
      .mockResolvedValue('ready');
    const available = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const lifecycle = new BossPageLifecycle({ allowInitialNavigation: true, inspectPage: inspect });
    const pending = lifecycle.waitReady(signal(), {
      timeoutMs: 60000,
      available,
    });
    await vi.advanceTimersByTimeAsync(2100);
    expect(await pending).toBe(0);
    expect(available).toHaveBeenCalledTimes(2);
  });
});
