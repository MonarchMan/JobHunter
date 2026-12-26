import { assertExamples } from '../../../../scripts/test/examples.js';
import { afterEach, expect, it, vi, type Mock } from 'vitest';
import { AsyncSemaphore } from '@jobhunter/common/tasks';
import { PlatformError, type PlatformRowObserver } from '@jobhunter/recruitment/platform-contracts';
import { observePlatformMetrics } from '../../src/platform/application/platform-metrics.js';
import { observePlatformRequests } from '../../src/platform/application/platform-requests.js';
import {
  Job51HttpSession,
  type Job51RequestTemplate,
} from '../../src/platform/connectors/job51/job51.js';
import { Job51RequestObserver } from '../../src/platform/connectors/job51/job51-observer.js';

/** 脱敏合成模板，不包含真实账号、Cookie 或签名。 */
function template(page = 1): Job51RequestTemplate {
  return {
    url: `https://we.51job.com/api/job/search-pc?api_key=51job&pageSize=20&pageNum=${String(page)}&keyword=Java&decode__1048=fixture`,
    headers: { accept: 'application/json', cookie: 'test=fixture', sign: 'fixture' },
  };
}
/** 只构造用于职位边界的字段，其余平台个人字段不得进入投影。 */
function row(id = '100'): Record<string, string> {
  return {
    jobId: id,
    coId: '200',
    jobName: '开发工程师',
    companyName: '测试公司',
    jobAreaString: '上海',
    provideSalaryString: '1-2万',
    workYearString: '1年',
    degreeString: '本科',
    jobHref: `https://jobs.51job.com/shanghai/${id}.html?req=private`,
    jobDescribe: '工作职责：开发与维护系统。\n任职要求：熟悉 Java。',
    hrName: '不应持久化',
  };
}
/** 合成一页 JSON，末页判据来自官网总数而非本地安全上限。 */
function response(items = [row()], totalCount = 1): Response {
  return Response.json({ status: '1', resultbody: { job: { items, totalCount } } });
}
/** 释放每个合成样本独立使用的夹具状态。 */
function resetExampleFixture(): void {
  vi.useRealTimers();
  vi.restoreAllMocks();
}
afterEach(resetExampleFixture);

it('fetches the exact observed URL and consumes full JSON detail without another HTTP', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response());
  const s = new Job51HttpSession({ fetch: fetcher });
  s.offer(template());
  expect(fetcher).not.toHaveBeenCalled();
  const batch = await s.readNext(new AbortController().signal);
  expect(batch).toMatchObject({ hasMore: false, skippedMissingCompanyId: 0 });
  expect(batch.candidates[0]).not.toHaveProperty('description');
  expect(batch.candidates[0]?.sourceUrl).toBe('https://jobs.51job.com/shanghai/100.html');
  expect(await s.readDetail('100', new AbortController().signal)).toMatchObject({
    description: row().jobDescribe,
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0]?.[0]).toBe(template().url);
  expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ redirect: 'manual' });
  expect(await s.readNext(new AbortController().signal)).toEqual({
    candidates: [],
    hasMore: false,
  });
});

const campusUrl = 'https://campus.51job.com/example/job.html';

it('同一校招专题下的职位按各自 ID 保存来源链接与正文', async () => {
  const items = ['101', '102'].map((id) => ({
    ...row(id),
    jobHref: campusUrl,
    companyHref: campusUrl,
    jobScheme: `qiancheng://home/show_job_info?jobid=${id}&property=fixture`,
    jobDescribe: `岗位职责 ${id}`,
  }));
  const session = new Job51HttpSession({ fetch: vi.fn().mockResolvedValue(response(items, 2)) });
  session.offer(template());
  const signal = new AbortController().signal;
  const { candidates } = await session.readNext(signal);
  expect(candidates.map((job) => job.externalJobId)).toEqual(['101', '102']);
  for (const job of candidates) {
    await expect(session.readDetail(job.externalJobId, signal)).resolves.toMatchObject({
      sourceUrl: campusUrl,
      description: `岗位职责 ${job.externalJobId}`,
    });
  }
});

assertExamples(
  [
    { jobScheme: 'qiancheng://home/show_job_info?jobid=999' },
    { jobScheme: 'qiancheng://home/show_job_info?jobid=100&jobid=999' },
    { companyHref: 'https://campus.51job.com/another/job.html' },
    {
      jobHref: 'https://example.org/example/job.html',
      companyHref: 'https://example.org/example/job.html',
    },
  ],
  resetExampleFixture,
)('校招入口与职位身份不符时拒绝该链接 %j', async (overrides) => {
  const item = {
    ...row(),
    jobHref: campusUrl,
    companyHref: campusUrl,
    jobScheme: 'qiancheng://home/show_job_info?jobid=100',
    ...overrides,
  };
  const session = new Job51HttpSession({ fetch: vi.fn().mockResolvedValue(response([item])) });
  session.offer(template());
  await expect(session.readNext(new AbortController().signal)).rejects.toMatchObject({
    reason: 'detail_url',
  });
});

it('资料搜索拒绝其他关键词的官网签名模板，不发送 HTTP', async () => {
  const fetcher = vi.fn<typeof fetch>();
  const session = new Job51HttpSession({ fetch: fetcher, expectedKeyword: 'Python' });
  session.offer(template());
  await expect(session.readNext(new AbortController().signal)).rejects.toMatchObject({
    category: 'parse_changed',
    reason: 'query_changed',
  });
  expect(fetcher).not.toHaveBeenCalled();
});

it('资料搜索只消费所选关键词的官网模板', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response());
  const session = new Job51HttpSession({ fetch: fetcher, expectedKeyword: 'Java' });
  session.offer(template());
  await expect(session.readNext(new AbortController().signal)).resolves.toMatchObject({
    hasMore: false,
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('reads observed first and last pages with a configured gap and no invented signature', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      response(
        Array.from({ length: 20 }, (_, i) => row(String(100 + i))),
        42,
      ),
    )
    .mockResolvedValueOnce(response([row('140'), row('141')], 42));
  const requestTimes: number[] = [];
  const timedFetch: typeof fetch = (...args) => {
    requestTimes.push(performance.now());
    return fetcher(...args);
  };
  const s = new Job51HttpSession({ fetch: timedFetch, requestIntervalMs: 50 });
  s.offer(template());
  expect((await s.readNext(new AbortController().signal)).hasMore).toBe(true);
  s.offer(template(3));
  const pending = s.readNext(new AbortController().signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect((await pending).hasMore).toBe(false);
  expect((requestTimes[1] ?? 0) - (requestTimes[0] ?? 0)).toBeGreaterThanOrEqual(40);
  expect(fetcher.mock.calls[1]?.[0]).toBe(template(3).url);
}, 10_000);

it('自建页仅在缺少下一批模板时触发一次官网正常分页，职位仍由 HTTP 获取', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      response(
        Array.from({ length: 20 }, (_, i) => row(String(100 + i))),
        21,
      ),
    )
    .mockResolvedValueOnce(response([row('120')], 21));
  const loadNextPage = vi.fn((currentPage: number) => {
    expect(currentPage).toBe(1);
    session.offer(template(2));
    return Promise.resolve();
  });
  const session = new Job51HttpSession({ fetch: fetcher, loadNextPage });
  session.offer(template());
  expect((await session.readNext(new AbortController().signal)).hasMore).toBe(true);
  expect(loadNextPage).not.toHaveBeenCalled();
  expect((await session.readNext(new AbortController().signal)).hasMore).toBe(false);
  expect(loadNextPage).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls.map((call) => call[0])).toEqual([template().url, template(2).url]);
});

it.each([true, false])('前程无忧翻页点击成功=%s，只按已触发的请求计数', async (clicked) => {
  const sent = vi.fn();
  const signal = new AbortController().signal;
  const fetcher = pagedFetcher(40);
  const session = new Job51HttpSession({
    fetch: fetcher,
    loadNextPage: () => {
      if (!clicked)
        return Promise.reject(new PlatformError('session_unavailable', null, 'template_required'));
      session.fail(new PlatformError('network_error'));
      return Promise.resolve();
    },
  });
  session.offer(template());
  await session.readNext(signal);
  await expect(observePlatformRequests(sent, () => session.readNext(signal))).rejects.toMatchObject(
    {
      category: clicked ? 'network_error' : 'session_unavailable',
    },
  );
  expect(sent.mock.calls).toEqual(clicked ? [['navigation']] : []);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('跨页职位重叠时区分原始条数、有效候选和缺少公司身份', async () => {
  const firstPage = Array.from({ length: 20 }, (_, i) => row(String(100 + i)));
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(response(firstPage, 23))
    .mockResolvedValueOnce(response([row('100'), row('120'), { ...row('121'), coId: '' }], 23));
  const session = new Job51HttpSession({ fetch: fetcher, expectedKeyword: 'Java' });
  const signal = new AbortController().signal;
  session.offer(template());
  await session.readNext(signal);
  session.offer(template(2));
  const samples: number[] = [];
  const observe = vi.fn<PlatformRowObserver>();
  const result = await observePlatformMetrics(
    (sample) => {
      if (sample.key === 'parseMs') samples.push(sample.elapsed);
    },
    () => session.readNext(signal, observe),
  );
  expect(result).toMatchObject({
    receivedCount: 3,
    skippedMissingCompanyId: 1,
    candidates: [{ externalJobId: '120' }],
  });
  const labels = { title: '开发工程师', company: '测试公司' };
  expect(observe.mock.calls).toEqual([
    [
      { ...labels, externalJobId: '100', sourceUrl: 'https://jobs.51job.com/shanghai/100.html' },
      1,
      'duplicate',
    ],
    [result.candidates[0], 2],
    [
      { ...labels, externalJobId: '121', sourceUrl: 'https://jobs.51job.com/shanghai/121.html' },
      3,
      'missing_company',
    ],
  ]);
  expect(observe.mock.calls[1]?.[0]).toBe(result.candidates[0]);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(samples.length).toBeGreaterThan(0);
  expect(samples.every((ms) => ms >= 0)).toBe(true);
});

it('前程无忧主动翻页等到新模板才归还名额，后续 HTTP 读取独立申请', async () => {
  const network = new AsyncSemaphore(1);
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      response(
        Array.from({ length: 20 }, (_, i) => row(String(100 + i))),
        21,
      ),
    )
    .mockResolvedValueOnce(response([row('120')], 21));
  const loadNextPage = vi.fn(() => Promise.resolve());
  const session = new Job51HttpSession({ fetch: fetcher, loadNextPage, network });
  const signal = new AbortController().signal;
  session.offer(template());
  await session.readNext(signal);
  expect(network.activeCount).toBe(0);
  const second = session.readNext(signal);
  await vi.waitFor(() => {
    expect(loadNextPage).toHaveBeenCalledOnce();
  });
  expect(network.activeCount).toBe(1);
  expect(fetcher).toHaveBeenCalledOnce();
  session.offer(template(2));
  await expect(second).resolves.toMatchObject({ hasMore: false });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(network.activeCount).toBe(0);
});

it('已预取下一页时不重复操作官网分页', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      response(
        Array.from({ length: 20 }, (_, i) => row(String(100 + i))),
        21,
      ),
    )
    .mockResolvedValueOnce(response([row('120')], 21));
  const loadNextPage = vi.fn(() => Promise.resolve());
  const session = new Job51HttpSession({ fetch: fetcher, loadNextPage });
  session.offer(template());
  await session.readNext(new AbortController().signal);
  session.offer(template(2));
  await session.readNext(new AbortController().signal);
  expect(loadNextPage).not.toHaveBeenCalled();
});

/** 每个请求按真实页码返回独立的整页职位，便于检验有序消费。 */
function pagedFetcher(total: number): Mock<typeof fetch> {
  return vi.fn<typeof fetch>((url) => {
    if (typeof url !== 'string') throw new TypeError('Expected observed URL');
    const page = Number(new URL(url).searchParams.get('pageNum'));
    const items = Array.from({ length: 20 }, (_, i) => row(String(page * 20 + i)));
    return Promise.resolve(response(items, total));
  });
}

it('自建页首屏与后续预取乱序时仍逐页读取，不跳过中间职位', async () => {
  const fetcher = pagedFetcher(60);
  const loadNextPage = vi.fn(() => Promise.resolve());
  const session = new Job51HttpSession({ fetch: fetcher, expectedKeyword: 'Java', loadNextPage });
  const signal = new AbortController().signal;
  for (const page of [2, 1, 3, 2]) session.offer(template(page));
  for (const page of [1, 2, 3]) {
    const batch = await session.readNext(signal);
    expect(batch.hasMore).toBe(page < 3);
    expect(batch.candidates).toHaveLength(20);
  }
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([1, 2, 3].map((n) => template(n).url));
  expect(loadNextPage).not.toHaveBeenCalled();
});

it('自建页收到第三页时仍等待第二页，避免假末页和重复点击', async () => {
  const fetcher = pagedFetcher(60);
  const loadNextPage = vi.fn(() => Promise.resolve());
  const session = new Job51HttpSession({ fetch: fetcher, loadNextPage });
  const signal = new AbortController().signal;
  session.offer(template());
  await session.readNext(signal);
  session.offer(template(3));
  const pending = session.readNext(signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
  session.offer(template(2));
  await expect(pending).resolves.toMatchObject({ hasMore: true });
  expect(fetcher.mock.calls[1]?.[0]).toEqual(template(2).url);
  expect(loadNextPage).not.toHaveBeenCalled();
});

it('第二十页仍有后续数据时单独返回会话容量限制', async () => {
  const fetcher = pagedFetcher(421);
  const session = new Job51HttpSession({ fetch: fetcher, expectedKeyword: 'Java' });
  const signal = new AbortController().signal;
  for (let page = 1; page <= 20; page++) {
    session.offer(template(page));
    const batch = await session.readNext(signal);
    expect(batch.hasMore).toBe(true);
    expect(batch.capacityReached).toBe(page === 20 ? true : undefined);
  }
  await expect(session.readNext(signal)).rejects.toMatchObject({ category: 'session_unavailable' });
  expect(fetcher).toHaveBeenCalledTimes(20);
});

assertExamples(
  [
    [
      'cross origin',
      () => ({ ...template(), url: template().url.replace('we.51job.com', 'evil.test') }),
    ],
    ['unknown query', () => ({ ...template(), url: template().url + '&unknown=1' })],
    ['duplicate page', () => ({ ...template(), url: template().url + '&pageNum=1' })],
    ['header injection', () => ({ ...template(), headers: { cookie: 'a\r\nb' } })],
  ] as const,
  resetExampleFixture,
)('rejects %s before HTTP', async (_name, build) => {
  const fetcher = vi.fn<typeof fetch>();
  const s = new Job51HttpSession({ fetch: fetcher });
  s.offer(build());
  await expect(s.readNext(new AbortController().signal)).rejects.toMatchObject({
    category: 'parse_changed',
  });
  expect(fetcher).not.toHaveBeenCalled();
});

assertExamples(
  [
    ['empty nonterminal', () => response([], 20)],
    ['short nonterminal', () => response([row()], 40)],
    ['duplicate ids', () => response([row(), row()], 2)],
    ['missing description', () => response([{ ...row(), jobDescribe: '' }])],
    ['foreign detail', () => response([{ ...row(), jobHref: 'https://evil.test/100.html' }])],
    [
      'mismatched identity',
      () => response([{ ...row(), jobHref: 'https://jobs.51job.com/shanghai/999.html' }]),
    ],
  ] as const,
  resetExampleFixture,
)('freezes %s and never retries', async (_name, build) => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(build());
  const s = new Job51HttpSession({ fetch: fetcher });
  s.offer(template());
  await expect(s.readNext(new AbortController().signal)).rejects.toMatchObject({
    category: 'parse_changed',
  });
  s.offer(template(2));
  await expect(s.readNext(new AbortController().signal)).rejects.toBeInstanceOf(Error);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

assertExamples(
  [
    [403, 'access_blocked'],
    [429, 'rate_limited'],
    [500, 'upstream_error'],
  ] as const,
  resetExampleFixture,
)('classifies HTTP %s', async (status, category) => {
  const s = new Job51HttpSession({
    fetch: vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status })),
  });
  s.offer(template());
  await expect(s.readNext(new AbortController().signal)).rejects.toMatchObject({
    category,
    businessCode: null,
    evidence: { httpStatus: status },
  });
});

it('counts known missing company identities without fabricating IDs', async () => {
  const s = new Job51HttpSession({
    fetch: vi.fn<typeof fetch>().mockResolvedValue(response([{ ...row(), coId: '' }])),
  });
  s.offer(template());
  expect(await s.readNext(new AbortController().signal)).toEqual({
    candidates: [],
    hasMore: false,
    skippedMissingCompanyId: 1,
  });
});

it('前程无忧缺公司身份时只给出已核验的链接，未知目标不阻断同批候选', async () => {
  const items = [
    { ...row('100'), coId: '', jobHref: 'https://other.example/a/100.html?token=private' },
    { ...row('101'), coId: '', jobHref: 'https://jobs.51job.com/a/999.html' },
    {
      ...row('102'),
      coId: '',
      jobHref: campusUrl,
      companyHref: campusUrl,
      jobScheme: 'qiancheng://home/show_job_info?jobid=102&property=private',
    },
    { ...row('103'), coId: '', jobHref: 'https://user:private@jobs.51job.com/a/103.html' },
    row('104'),
  ];
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(items, items.length));
  const session = new Job51HttpSession({ fetch: fetcher });
  session.offer(template());
  const observe = vi.fn<PlatformRowObserver>();
  const batch = await session.readNext(new AbortController().signal, observe);
  expect(batch).toMatchObject({
    skippedMissingCompanyId: 4,
    candidates: [{ externalJobId: '104' }],
  });
  expect(observe.mock.calls.map(([job, index, reason]) => [job.sourceUrl, index, reason])).toEqual([
    [undefined, 1, 'missing_company'],
    [undefined, 2, 'missing_company'],
    [campusUrl, 3, 'missing_company'],
    [undefined, 4, 'missing_company'],
    ['https://jobs.51job.com/shanghai/104.html', 5, undefined],
  ]);
  expect(JSON.stringify(observe.mock.calls)).not.toMatch(/private|qiancheng|不应持久化|工作职责/);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

assertExamples(
  [
    ['content_type', () => new Response('<html>private-secret</html>')],
    ['missing_body', () => new Response(null, { headers: { 'content-type': 'application/json' } })],
    [
      'body_limit',
      () =>
        new Response('x'.repeat(2 * 1024 * 1024 + 1), {
          headers: { 'content-type': 'application/json' },
        }),
    ],
    [
      'json',
      () => new Response('private-secret', { headers: { 'content-type': 'application/json' } }),
    ],
    ['envelope', () => Response.json({ status: 1, secret: 'private-secret' })],
    ['job_schema', () => response([{ ...row(), jobDescribe: '' }])],
    ['pagination', () => response([row()], 40)],
    ['detail_url', () => response([{ ...row(), jobHref: 'private-secret' }])],
  ] as const,
  resetExampleFixture,
)(
  'reports only a fixed %s stage and freezes without retaining response values',
  async (stage, build) => {
    // 1、各失败分支必须保留 parse_changed 类别，不导出响应或校验库原文。
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(build());
    const session = new Job51HttpSession({ fetch: fetcher });
    session.offer(template());
    const expected = {
      category: 'parse_changed',
      stage,
      message: `Platform request failed: parse_changed [51job:${stage}]`,
    };
    await expect(session.readNext(new AbortController().signal)).rejects.toMatchObject(expected);
    // 2、失败后新模板不能恢复采集，避免诊断触发重试。
    session.offer(template(2));
    await expect(session.readNext(new AbortController().signal)).rejects.toMatchObject(expected);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(session.active).toBe(false);
  },
);

it('separates query changes from malformed request templates without leaking either value', async () => {
  // 1、查询变化有独立阶段，消息不含新旧查询值。
  const session = new Job51HttpSession();
  session.offer(template());
  session.offer({ ...template(2), url: template(2).url.replace('Java', 'private-secret') });
  await expect(session.readNext(new AbortController().signal)).rejects.toMatchObject({
    category: 'parse_changed',
    stage: 'query_changed',
    message: 'Platform request failed: parse_changed [51job:query_changed]',
  });
  // 2、未知模板字段仍拒绝，不因为增加诊断而扩大允许请求范围。
  const invalid = new Job51HttpSession();
  invalid.offer({ ...template(), url: template().url + '&unknown=private-secret' });
  await expect(invalid.readNext(new AbortController().signal)).rejects.toMatchObject({
    category: 'parse_changed',
    stage: 'request_template',
    message: 'Platform request failed: parse_changed [51job:request_template]',
  });
});

it('rejects query changes and never reads an unselected detail', async () => {
  const s = new Job51HttpSession();
  s.offer(template());
  s.offer({ ...template(2), url: template(2).url.replace('Java', 'Python') });
  expect(s.active).toBe(false);
  await expect(s.readDetail('100', new AbortController().signal)).rejects.toMatchObject({
    category: 'parse_changed',
  });
});

it('cancels waiting for a new browser batch without an upstream request', async () => {
  const fetcher = vi.fn<typeof fetch>();
  const s = new Job51HttpSession({ fetch: fetcher });
  const controller = new AbortController();
  const pending = s.readNext(controller.signal);
  const rejected = expect(pending).rejects.toMatchObject({ category: 'session_unavailable' });
  controller.abort();
  await rejected;
  expect(fetcher).not.toHaveBeenCalled();
  expect(s.active).toBe(false);
});

it('observes only the selected successful search request and clears on detachment', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response());
  const s = new Job51HttpSession({ fetch: fetcher });
  const observer = new Job51RequestObserver('selected', s);
  const emit = (method: string, params: Record<string, unknown>, sessionId = 'selected'): void => {
    observer.accept({ method, params, sessionId });
  };
  emit(
    'Network.requestWillBeSent',
    { requestId: 'ignored', request: { url: template().url, method: 'GET', headers: {} } },
    'other',
  );
  emit('Network.requestWillBeSent', { requestId: 'ok', request: { ...template(), method: 'GET' } });
  emit('Network.requestWillBeSentExtraInfo', {
    requestId: 'ok',
    headers: { cookie: 'test=fixture' },
  });
  emit('Network.responseReceived', { requestId: 'ok', response: { status: 200 } });
  expect(fetcher).not.toHaveBeenCalled();
  await s.readNext(new AbortController().signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
  emit('Target.detachedFromTarget', { sessionId: 'selected' }, '');
  expect(s.active).toBe(false);
});

const verificationHtml = '<html><head><meta name="aliyun_waf_aa" content="fixture"></head></html>';

assertExamples(
  [
    ['wrong-keyword', 'parse_changed', 'query_changed'],
    ['wrong-page', 'parse_changed', 'query_changed'],
    ['waf', 'access_blocked', 'verification_required'],
    ['too-large', 'parse_changed', 'body_limit'],
    ['missing', 'parse_changed', 'browser_response_unavailable'],
    ['invalid-json', 'parse_changed', 'json'],
    ['rate', 'rate_limited', null],
  ] as const,
  resetExampleFixture,
)('前程无忧浏览器模式 %s 冻结后不切换 HTTP', async (kind, category, reason) => {
  const fetcher = vi.fn<typeof fetch>();
  const session = new Job51HttpSession({
    browserMode: true,
    expectedKeyword: 'Java',
    fetch: fetcher,
  });
  const read = vi.fn(() =>
    Promise.resolve(
      kind === 'too-large'
        ? 'x'.repeat(2 * 1024 * 1024 + 1)
        : kind === 'missing'
          ? undefined
          : kind === 'waf'
            ? verificationHtml
            : 'invalid-json',
    ),
  );
  const observer = new Job51RequestObserver('selected', session, read);
  const url = kind === 'wrong-keyword' ? template().url.replace('Java', 'Python') : template().url;
  const emit = (method: string, params: Record<string, unknown>): void => {
    observer.accept({ method, sessionId: 'selected', params: { requestId: 'id', ...params } });
  };
  emit('Network.requestWillBeSent', { request: { url, method: 'GET' } });
  emit('Network.responseReceived', {
    response: {
      status: kind === 'rate' ? 429 : 200,
      url: kind === 'wrong-page' ? template(2).url : url,
      mimeType: kind === 'waf' ? 'text/html' : 'application/json',
    },
  });
  emit('Network.loadingFinished', {});
  for (let attempt = 0; attempt < 2; attempt++)
    await expect(session.readNext(AbortSignal.timeout(1000))).rejects.toMatchObject({
      category,
      reason,
    });
  expect(read).toHaveBeenCalledTimes(kind.startsWith('wrong') ? 0 : 1);
  expect(fetcher).not.toHaveBeenCalled();
});

it('浏览器预取次页时按页交付，不访问请求头、重复点击或混用其他请求正文', async () => {
  const loadNextPage = vi.fn(() => Promise.resolve());
  const session = new Job51HttpSession({
    browserMode: true,
    expectedKeyword: 'Java',
    loadNextPage,
  });
  const first = Array.from({ length: 20 }, (_, i) => row(String(100 + i)));
  const read = vi.fn((id: string) =>
    id === 'one' ? response(first, 21).text() : response([row('120')], 21).text(),
  );
  const observer = new Job51RequestObserver('selected', session, read);
  const emit = (method: string, requestId: string, params = {}): void => {
    observer.accept({ method, sessionId: 'selected', params: { requestId, ...params } });
  };
  for (const [id, n] of [
    ['one', 1],
    ['two', 2],
  ] as const) {
    emit('Network.requestWillBeSent', id, {
      request: {
        url: template(n).url,
        method: 'GET',
        get headers(): never {
          throw new Error('Unexpected credential access');
        },
      },
    });
    emit('Network.responseReceived', id, {
      response: { status: 200, mimeType: 'application/json', url: template(n).url },
    });
  }
  emit('Network.loadingFinished', 'unknown');
  emit('Network.loadingFinished', 'one');
  const firstBatch = await session.readNext(AbortSignal.timeout(1000));
  expect(firstBatch.candidates).toHaveLength(20);
  const second = session.readNext(AbortSignal.timeout(1000));
  emit('Network.loadingFinished', 'two');
  await expect(second).resolves.toMatchObject({
    hasMore: false,
    candidates: [{ externalJobId: '120' }],
  });
  expect(read.mock.calls).toEqual([['one'], ['two']]);
  expect(loadNextPage).not.toHaveBeenCalled();
});

it('CDP 附加头先到时按标签页及请求编号配对，不混用其他请求头', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response());
  const session = new Job51HttpSession({ fetch: fetcher });
  const observer = new Job51RequestObserver('selected', session);
  const emit = (method: string, params: Record<string, unknown>, sessionId = 'selected'): void => {
    observer.accept({ method, params, sessionId });
  };
  emit('Network.requestWillBeSentExtraInfo', { requestId: 'ok', headers: { cookie: 'right' } });
  emit('Network.requestWillBeSentExtraInfo', { requestId: 'other', headers: { cookie: 'wrong' } });
  emit(
    'Network.requestWillBeSentExtraInfo',
    { requestId: 'ok', headers: { cookie: 'wrong' } },
    'other',
  );
  emit('Network.requestWillBeSent', { requestId: 'ok', request: { ...template(), method: 'GET' } });
  emit('Network.responseReceived', { requestId: 'ok', response: { status: 200 } });
  await session.readNext(AbortSignal.timeout(1_000));
  expect(fetcher.mock.calls[0]?.[1]?.headers).toMatchObject({ cookie: 'right' });
});

it('stops HTTP pagination when the list returns a WAF page with status 200', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(verificationHtml));
  const session = new Job51HttpSession({ fetch: fetcher });
  session.offer(template());
  const signal = new AbortController().signal;
  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(session.readNext(signal)).rejects.toMatchObject({
      category: 'access_blocked',
      reason: 'verification_required',
      businessCode: null,
      evidence: { httpStatus: 200 },
    });
  }
  expect(fetcher).toHaveBeenCalledTimes(1);
});

assertExamples(
  [
    [undefined, 'parse_changed', 'content_type'],
    ['<html>unknown</html>', 'parse_changed', 'content_type'],
    [verificationHtml, 'access_blocked', 'verification_required'],
  ],
  resetExampleFixture,
)('classifies browser HTML without replaying the search (%s)', async (body, category, reason) => {
  const fetcher = vi.fn<typeof fetch>();
  const session = new Job51HttpSession({ fetch: fetcher });
  const observer = new Job51RequestObserver('selected', session, () => Promise.resolve(body));
  observer.accept({
    sessionId: 'selected',
    method: 'Network.requestWillBeSent',
    params: { requestId: 'search', request: { ...template(), method: 'GET' } },
  });
  observer.accept({
    sessionId: 'selected',
    method: 'Network.responseReceived',
    params: { requestId: 'search', response: { status: 200, mimeType: 'text/html' } },
  });
  observer.accept({
    sessionId: 'selected',
    method: 'Network.loadingFinished',
    params: { requestId: 'search' },
  });
  await expect(session.readNext(new AbortController().signal)).rejects.toMatchObject({
    category,
    reason,
  });
  expect(fetcher).not.toHaveBeenCalled();
});
