import { afterEach, expect, it, vi } from 'vitest';
import { observePlatformRequests } from '../../src/platform/application/platform-requests.js';
import { ZhilianSearchHttpSession } from '../../src/platform/connectors/index.js';
import { zhilianSearchFixture as fixture } from './fixtures/zhilian-search-fixture.js';
import { zhilianSessionFromHome } from '../../src/platform/connectors/zhilian/zhilian-home.js';

/** 协议样本的嵌套对象副本允许按用例修改，原始共享样本保持只读。 */
type MutableFixture<T> = {
  -readonly [K in keyof T]: T[K] extends object ? MutableFixture<T[K]> : T[K];
};
/** 返回独立可修改的详情样本，不改变共享夹具。 */
function detailFixture(): MutableFixture<typeof fixture.detail> {
  return structuredClone(fixture.detail);
}

const signal = new AbortController().signal;
/** 合成结果使用相同协议，不包含真实个人令牌。 */
function batch(
  rows = [fixture.row],
  end = 1,
): {
  code: number;
  apiCode: number;
  data: {
    statusCode: number;
    isVerification: number;
    count: number;
    isEndPage: number;
    list: (typeof fixture.row)[];
  };
} {
  return {
    code: 200,
    apiCode: 200,
    data: { statusCode: 200, isVerification: 0, count: 40, isEndPage: end, list: rows },
  };
}
/** 递增时钟仅用于离线测试，不影响默认零固定间隔。 */
function setup(responses: unknown[]): {
  fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
  session: ZhilianSearchHttpSession;
} {
  let now = 0;
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(() => Promise.resolve(Response.json(responses.shift())));
  return {
    fetcher,
    session: new ZhilianSearchHttpSession({
      templates: fixture.templates,
      fetch: fetcher,
      now: () => (now += 5001),
    }),
  };
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps the session after a Worker finishes its first task and honors an explicit interval', async ({
  signal,
}) => {
  vi.useFakeTimers();
  let now = 0;
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(batch([fixture.row], 0)))
    .mockResolvedValueOnce(Response.json(batch([{ ...fixture.row, number: 'NEXT' }])));
  const session = new ZhilianSearchHttpSession({
    templates: fixture.templates,
    fetch: fetcher,
    requestIntervalMs: 50,
    now: () => now,
  });
  const first = new AbortController();
  await session.readNext(first.signal);
  first.abort('finished');
  // 1、第二个请求先进入等待，验证间隔约束作用于相邻请求的开始时间。
  const next = session.readNext(signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
  // 2、推进可控时钟与计时器，避免墙钟精度和全量测试负载影响断言。
  now = 50;
  await vi.advanceTimersByTimeAsync(50);
  expect((await next).candidates[0]?.externalJobId).toBe('NEXT');
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('preserves search filters across pages and requests independent verified detail', async () => {
  const second = { ...fixture.row, number: 'CC_NEXT' };
  const { session, fetcher } = setup([batch([fixture.row], 0), batch([second]), fixture.detail]);
  expect((await session.readNext(signal)).hasMore).toBe(true);
  expect((await session.readNext(signal)).candidates[0]?.externalJobId).toBe('CC_NEXT');
  expect(await session.readDetail('TEST_JOB', signal)).toMatchObject({
    description: '负责示例研发。\n编写单元测试。',
    sourceUrl: 'https://www.zhaopin.com/jobdetail/TEST_JOB.htm',
  });
  for (let i = 0; i < 2; i++) {
    const sentBody = fetcher.mock.calls[i]?.[1]?.body;
    if (typeof sentBody !== 'string') throw new Error('Missing JSON body');
    expect(JSON.parse(sentBody)).toMatchObject({
      S_SOU_FULL_INDEX: '示例岗位',
      S_SOU_WORK_CITY: '101',
      S_SOU_WORK_EXPERIENCE: '0305',
      pageIndex: i + 1,
    });
    expect(fetcher.mock.calls[i]?.[0]).toBe(fixture.templates.list.url);
    expect(new Headers(fetcher.mock.calls[i]?.[1]?.headers).has('cookie')).toBe(false);
  }
  expect(fetcher.mock.calls[2]?.[1]?.method).toBe('GET');
  const sentUrl = fetcher.mock.calls[2]?.[0];
  if (typeof sentUrl !== 'string') throw new Error('Missing URL');
  expect(new URL(sentUrl).searchParams.get('number')).toBe('TEST_JOB');
  expect(await session.readNext(signal)).toEqual({ candidates: [], hasMore: false });
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('preserves the observed unordered-list description in a main-site detail', async () => {
  // 1、主站详情允许无属性 ul/li；正文仍只能来自通过身份核对的独立 HTTP 响应。
  const detail = detailFixture();
  detail.data.detailedPosition.jobDesc = '<div>职责<ul><li>开发。</li><li>测试。</li></ul></div>';
  const { session } = setup([batch(), detail]);
  await session.readNext(signal);
  expect((await session.readDetail('TEST_JOB', signal)).description).toBe(
    '职责\n- 开发。\n- 测试。',
  );
});

it('decodes main-site arrows once and keeps encoded line breaks as literal text', async () => {
  const detail = detailFixture();
  detail.data.detailedPosition.jobDesc =
    '<div>解析 -&gt; 检索 -&#62; 生成<br>示例 &lt;br&gt; &amp;gt; &amp; &#x1F680;</div>';
  const { session } = setup([batch(), detail]);
  await session.readNext(signal);
  expect((await session.readDetail('TEST_JOB', signal)).description).toBe(
    '解析 -> 检索 -> 生成\n示例 <br> &gt; & 🚀',
  );
});

it.each(['', '   ', '<p>&nbsp;</p>', '&unknown;', '<div>未闭合'])(
  'keeps the next job and page available after an isolated description failure: %s',
  async (jobDesc) => {
    // 1、只隔离首条正文，当前页第二条与下一页仍使用原始会话和游标。
    const invalid = detailFixture();
    invalid.data.detailedPosition.jobDesc = jobDesc;
    const valid = detailFixture();
    valid.data.detailedPosition.positionNumber = 'SECOND';
    const { session, fetcher } = setup([
      batch([fixture.row, { ...fixture.row, number: 'SECOND' }], 0),
      invalid,
      valid,
      batch([{ ...fixture.row, number: 'THIRD' }]),
    ]);
    await session.readNext(signal);
    await expect(session.readDetail('TEST_JOB', signal)).rejects.toMatchObject({
      category: 'parse_changed',
      reason: 'detail_description_format',
    });
    expect((await session.readDetail('SECOND', signal)).externalJobId).toBe('SECOND');
    expect((await session.readNext(signal)).candidates[0]?.externalJobId).toBe('THIRD');
    expect(fetcher).toHaveBeenCalledTimes(4);
  },
);

it('确认身份后的超长正文只影响本条，后续详情继续使用原会话', async () => {
  const invalid = detailFixture();
  invalid.data.detailedPosition.jobDesc = 'a'.repeat(200_001);
  const valid = detailFixture();
  valid.data.detailedPosition.positionNumber = 'SECOND';
  const { session, fetcher } = setup([
    batch([fixture.row, { ...fixture.row, number: 'SECOND' }]),
    invalid,
    valid,
  ]);
  await session.readNext(signal);
  await expect(session.readDetail('TEST_JOB', signal)).rejects.toMatchObject({
    reason: 'detail_description_format',
  });
  expect((await session.readDetail('SECOND', signal)).externalJobId).toBe('SECOND');
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('freezes on detail identity and schema failures even if the description is also invalid', async () => {
  for (const reason of ['detail_identity_mismatch', 'detail_schema_invalid']) {
    const detail = detailFixture();
    detail.data.detailedPosition.jobDesc = 'a'.repeat(200_001);
    detail.data.detailedCompany.companyNumber =
      reason === 'detail_identity_mismatch' ? 'OTHER' : '';
    const { session, fetcher } = setup([batch(), detail]);
    await session.readNext(signal);
    await expect(session.readDetail('TEST_JOB', signal)).rejects.toMatchObject({
      category: 'parse_changed',
      reason,
    });
    await expect(session.readNext(signal)).rejects.toThrow('session_unavailable');
    expect(fetcher).toHaveBeenCalledTimes(2);
  }
});

it('验证标记与业务拦截码同时返回时保留验证原因和业务码', async () => {
  const { session, fetcher } = setup([{ code: 2024, data: { isVerification: 1 } }]);
  await expect(session.readNext(signal)).rejects.toMatchObject({
    category: 'access_blocked',
    reason: 'verification_required',
    businessCode: 2024,
  });
  await expect(session.readNext(signal)).rejects.toThrow('session_unavailable');
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('上游业务异常不要求提供成功列表字段', async () => {
  const { session } = setup([{ code: 200, apiCode: 200, data: { statusCode: 502 } }]);
  await expect(session.readNext(signal)).rejects.toMatchObject({
    category: 'upstream_error',
    businessCode: 502,
  });
});

it('官网仅返回验证标记也立即停止，不能归为列表结构变化', async () => {
  const { session, fetcher } = setup([{ code: 200, apiCode: 200, data: { isVerification: 1 } }]);
  await expect(session.readNext(signal)).rejects.toMatchObject({
    category: 'access_blocked',
    reason: 'verification_required',
  });
  await expect(session.readNext(signal)).rejects.toThrow('session_unavailable');
  expect(fetcher).toHaveBeenCalledOnce();
});

it('rejects malformed unordered-list structure in a main-site detail', async () => {
  const detail = detailFixture();
  detail.data.detailedPosition.jobDesc = '<ul><li>正文</ul>';
  const { session } = setup([batch(), detail]);
  await session.readNext(signal);
  await expect(session.readDetail('TEST_JOB', signal)).rejects.toMatchObject({
    category: 'parse_changed',
    reason: 'detail_description_format',
  });
});
it.each([
  'foreign',
  'unknown-query',
  'auth-mismatch',
  'unknown-body',
  'wrong-platform',
  'header-injection',
  'wrong-detail',
] as const)('rejects %s templates', (kind) => {
  const t = structuredClone(fixture.templates);
  let list = { ...t.list };
  let detail = { ...t.detail };
  if (kind === 'foreign')
    list = { ...list, url: list.url.replace('fe-api.zhaopin.com', 'evil.example') };
  if (kind === 'unknown-query') list = { ...list, url: list.url + '&unknown=value' };
  if (kind === 'auth-mismatch')
    detail = { ...detail, url: detail.url.replace('at=test-at', 'at=other') };
  if (kind === 'unknown-body')
    list = { ...list, body: JSON.stringify({ ...JSON.parse(list.body), unreviewed: 'x' }) };
  if (kind === 'wrong-platform')
    list = { ...list, headers: { ...list.headers, 'x-zp-platform': '14' } };
  if (kind === 'header-injection')
    list = { ...list, headers: { ...list.headers, Accept: 'a\r\nb' } };
  if (kind === 'wrong-detail')
    detail = { ...detail, url: detail.url.replace('position-detailv3', 'send-message') };
  expect(() => new ZhilianSearchHttpSession({ templates: { list, detail } })).toThrow(
    'parse_changed',
  );
});
it.each([
  ['duplicate', 'parse_changed', 'list_pagination'],
  ['empty', 'parse_changed', 'list_pagination'],
  ['verification', 'access_blocked', 'verification_required'],
  ['business', 'upstream_error', null],
  ['malformed', 'parse_changed', 'list_schema'],
  ['count', 'parse_changed', 'list_pagination'],
] as const)('freezes on %s list', async (kind, category, reason) => {
  const raw = batch();
  if (kind === 'duplicate') raw.data.list = [fixture.row, fixture.row];
  if (kind === 'empty') {
    raw.data.list = [];
    raw.data.isEndPage = 0;
  }
  if (kind === 'verification') raw.data.isVerification = 1;
  if (kind === 'business') raw.code = 210;
  if (kind === 'malformed') raw.data.list = [{ ...fixture.row, number: '' }];
  if (kind === 'count') raw.data.count = 0;
  const { session, fetcher } = setup([raw]);
  await expect(session.readNext(signal)).rejects.toMatchObject({ category, reason });
  await expect(session.readNext(signal)).rejects.toThrow('session_unavailable');
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('counts missing company IDs, deduplicates overlap and rejects fully repeated pages', async () => {
  const a = { ...fixture.row, number: 'A', companyNumber: '' },
    b = { ...fixture.row, number: 'B' };
  const { session } = setup([
    batch([a, fixture.row], 0),
    batch([fixture.row, b], 0),
    batch([a, b], 0),
  ]);
  const observe = vi.fn();
  const first = await session.readNext(signal, observe);
  expect(first).toMatchObject({
    skippedMissingCompanyId: 1,
    candidates: [{ externalJobId: 'TEST_JOB' }],
  });
  const second = await session.readNext(signal, observe);
  expect(second).toMatchObject({
    receivedCount: 2,
    skippedMissingCompanyId: 0,
    candidates: [{ externalJobId: 'B' }],
  });
  await expect(session.readNext(signal, observe)).rejects.toThrow('parse_changed');
  // 主站公开链接不含详情接口里的认证和简历参数；整页异常不追加普通跳过记录。
  expect(observe.mock.calls).toEqual([
    [
      {
        externalJobId: 'A',
        title: '示例工程师',
        company: '示例公司',
        sourceUrl: 'https://www.zhaopin.com/jobdetail/A.htm',
      },
      1,
      'missing_company',
    ],
    [first.candidates[0], 2],
    [
      {
        externalJobId: 'TEST_JOB',
        title: '示例工程师',
        company: '示例公司',
        sourceUrl: 'https://www.zhaopin.com/jobdetail/TEST_JOB.htm',
      },
      1,
      'duplicate',
    ],
    [second.candidates[0], 2],
  ]);
  expect(observe.mock.calls[1]?.[0]).toBe(first.candidates[0]);
  expect(observe.mock.calls[3]?.[0]).toBe(second.candidates[0]);
});
it.each(['job', 'title', 'company', 'name', 'html', 'empty', 'malformed-html'] as const)(
  'rejects %s detail mismatch',
  async (kind) => {
    const raw = detailFixture();
    if (kind === 'job') raw.data.detailedPosition.positionNumber = 'other';
    if (kind === 'title') raw.data.detailedPosition.positionName = 'other';
    if (kind === 'company') raw.data.detailedCompany.companyNumber = 'other';
    if (kind === 'name') raw.data.detailedCompany.companyName = 'other';
    if (kind === 'html') raw.data.detailedPosition.jobDesc = '<div onclick="bad()">text</div>';
    if (kind === 'empty') raw.data.detailedPosition.jobDesc = '<div><br></div>';
    if (kind === 'malformed-html') raw.data.detailedPosition.jobDesc = '<div>text';
    const { session } = setup([batch(), raw]);
    await session.readNext(signal);
    await expect(session.readDetail('TEST_JOB', signal)).rejects.toThrow('parse_changed');
  },
);
it.each([
  [Response.json({ unexpected: true }), 'parse_changed', 'envelope'],
  [Response.json({ code: 200, apiCode: 2024, data: null }), 'access_blocked', null],
  [Response.json({ code: 2024 }), 'access_blocked', null],
  [
    Response.json({ code: 200, apiCode: 200, data: { isVerification: 1 } }),
    'access_blocked',
    'verification_required',
  ],
  [new Response('', { status: 429 }), 'rate_limited', null],
] as const)(
  'stops on a detail response failure before inspecting the job: %s',
  async (response, category, reason) => {
    const { session, fetcher } = setup([batch()]);
    await session.readNext(signal);
    fetcher.mockResolvedValueOnce(response);
    await expect(session.readDetail('TEST_JOB', signal)).rejects.toMatchObject({
      category,
      reason,
    });
    await expect(session.readNext(signal)).rejects.toThrow('session_unavailable');
    expect(fetcher).toHaveBeenCalledTimes(2);
  },
);

it('rejects undiscovered detail without upstream IO', async () => {
  const { session, fetcher } = setup([]);
  await expect(session.readDetail('unknown', signal)).rejects.toThrow('session_unavailable');
  expect(fetcher).not.toHaveBeenCalled();
});
it.each([302, 403, 429, 500])('never retries HTTP %s', async (status) => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status }));
  const session = new ZhilianSearchHttpSession({ templates: fixture.templates, fetch: fetcher });
  await expect(session.readNext(signal)).rejects.toMatchObject({
    category:
      status === 429 ? 'rate_limited' : status === 403 ? 'access_blocked' : 'upstream_error',
    businessCode: null,
    evidence: { httpStatus: status },
  });
  expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe('manual');
  await expect(session.readNext(signal)).rejects.toThrow('session_unavailable');
});
it.each([
  ['html', 'content_type'],
  ['oversized', 'body_limit'],
  ['broken-json', 'json'],
] as const)('rejects %s without fallback', async (mode, reason) => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
    new Response(mode === 'oversized' ? 'x'.repeat(2 * 1024 * 1024 + 1) : '<html>', {
      headers: { 'content-type': mode === 'html' ? 'text/html' : 'application/json' },
    }),
  );
  const session = new ZhilianSearchHttpSession({ templates: fixture.templates, fetch: fetcher });
  await expect(session.readNext(signal)).rejects.toMatchObject({
    category: 'parse_changed',
    reason,
  });
});
it('honors configured five seconds and cancels queued work without extra request', async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(batch([fixture.row], 0)));
  const permits = vi.fn();
  const session = new ZhilianSearchHttpSession({
    templates: fixture.templates,
    fetch: fetcher,
    requestIntervalMs: 5000,
    network: {
      run(signal, operation) {
        permits(signal);
        return operation();
      },
    },
  });
  const sent = vi.fn();
  await observePlatformRequests(sent, () => session.readNext(signal));
  const controller = new AbortController();
  const pending = observePlatformRequests(sent, () =>
    session.readDetail('TEST_JOB', controller.signal),
  );
  const rejected = expect(pending).rejects.toThrow('session_unavailable');
  await vi.advanceTimersByTimeAsync(4999);
  expect(permits).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledTimes(1);
  controller.abort();
  await rejected;
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(sent.mock.calls).toEqual([['list']]);
});

it('keeps the network permit until the response body is consumed, releasing it on failure', async () => {
  // 1、响应头先返回，正文在第二次读取时保持未完成，模拟网络仍在传输。
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(stream.readable, { headers: { 'content-type': 'application/json' } }),
    );
  let active = 0;
  const session = new ZhilianSearchHttpSession({
    templates: fixture.templates,
    fetch: fetcher,
    network: {
      async run(_signal, operation) {
        active++;
        try {
          return await operation();
        } finally {
          active--;
        }
      },
    },
  });
  const result = session.readNext(signal);
  const writer = stream.writable.getWriter();
  await writer.write(new TextEncoder().encode('{'));
  expect(active).toBe(1);
  // 2、截断 JSON 触发协议错误，不得泄漏网络名额。
  await writer.close();
  await expect(result).rejects.toMatchObject({ reason: 'json' });
  expect(active).toBe(0);
});
it('distinguishes twenty-page cap from a true end', async () => {
  const { session, fetcher } = setup(
    Array.from({ length: 20 }, (_, i) =>
      batch([{ ...fixture.row, number: `JOB_${String(i)}` }], 0),
    ),
  );
  for (let i = 0; i < 20; i++) expect((await session.readNext(signal)).hasMore).toBe(true);
  await expect(session.readNext(signal)).rejects.toThrow('session_unavailable');
  expect(fetcher).toHaveBeenCalledTimes(20);
});

it.each([
  ['ECONNRESET', 'connection_reset'],
  ['ECONNREFUSED', 'connection_refused'],
  ['ENOTFOUND', 'dns_error'],
  ['EAI_AGAIN', 'dns_error'],
  ['UND_ERR_SOCKET', 'socket_closed'],
  ['UND_ERR_CONNECT_TIMEOUT', 'connect_timeout'],
  ['UND_ERR_HEADERS_TIMEOUT', 'headers_timeout'],
  ['UND_ERR_BODY_TIMEOUT', 'body_timeout'],
  ['secret-token', 'unknown'],
])('sanitizes transport %s and freezes without retry', async (code, reason) => {
  // 1、故意把凭据放在异常消息与 cause 内，出边界后只能剩固定原因码。
  const cause = Object.assign(new Error('https://private.invalid/?at=secret-token'), { code });
  const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('secret-token', { cause }));
  const session = new ZhilianSearchHttpSession({ templates: fixture.templates, fetch: fetcher });
  const pending = session.readNext(signal);
  await expect(pending).rejects.toMatchObject({
    category: 'network_error',
    message: `Platform request failed: network_error [zhilian:${reason}]`,
  });
  await expect(pending).rejects.not.toHaveProperty('cause');
  // 2、失败后的再次调用不能发出新请求。
  await expect(session.readNext(signal)).rejects.toThrow('session_unavailable');
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each(['timeout', 'cancel'] as const)('distinguishes %s from a network reset', async (mode) => {
  // 1、显式控制超时信号，避免测试等待真实二十秒。
  const timeout = new AbortController();
  const caller = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
  const fetcher = vi.fn<typeof fetch>().mockImplementation(() => {
    timeout.abort();
    if (mode === 'cancel') caller.abort();
    return Promise.reject(Object.assign(new Error('secret-token'), { code: 'ECONNRESET' }));
  });
  const session = new ZhilianSearchHttpSession({ templates: fixture.templates, fetch: fetcher });
  // 2、取消优先于同时发生的超时；超时不可误标为连接重置。
  await expect(session.readNext(caller.signal)).rejects.toThrow(
    mode === 'cancel' ? 'session_unavailable' : '[zhilian:request_timeout]',
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('classifies failures while reading response body without exposing the cause', async () => {
  // 1、响应头已成功，但正文流断开；仍须保留固定传输诊断。
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.error(Object.assign(new Error('secret-token'), { code: 'ECONNRESET' }));
    },
  });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(stream, { headers: { 'content-type': 'application/json' } }));
  const session = new ZhilianSearchHttpSession({ templates: fixture.templates, fetch: fetcher });
  await expect(session.readNext(signal)).rejects.toThrow('[zhilian:connection_reset]');
  expect(fetcher).toHaveBeenCalledTimes(1);
});

const auth = {
  at: 'fixture-at',
  rt: 'fixture-rt',
  resumeNumber: 'fixture-resume',
  platform: 13,
  version: '0.0.0',
};
const request = {
  method: 'POST',
  url: 'https://fe-api.zhaopin.com/c/i/resume/preview-standardnode?at=fixture-at&rt=fixture-rt&platform=13&version=0.0.0',
  postData: JSON.stringify(auth),
};
const search = { keyword: '研发', city: '765' };

it('首页认证足以构造独立 HTTP 搜索与详情，不复制 Cookie 或普通追踪字段', async ({ signal }) => {
  vi.useFakeTimers();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        code: 200,
        apiCode: 200,
        data: { statusCode: 200, isVerification: 0, count: 1, isEndPage: 1, list: [fixture.row] },
      }),
    )
    .mockResolvedValueOnce(Response.json(fixture.detail));
  vi.stubGlobal('fetch', fetcher);
  const permits = vi.fn();
  const session = zhilianSessionFromHome(request, search, 5000, {
    run(signal, operation) {
      permits(signal);
      return operation();
    },
  });
  if (!session) throw new Error('Missing session');
  expect((await session.readNext(signal)).candidates).toHaveLength(1);
  // 1、只推进离线时钟，不让 node:timers/promises 产生真实等待。
  vi.setSystemTime(Date.now() + 5001);
  const detail = session.readDetail('TEST_JOB', signal);
  expect((await detail).description).toContain('负责示例研发');
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(permits).toHaveBeenCalledTimes(2);
  const body = fetcher.mock.calls[0]?.[1]?.body;
  expect(typeof body).toBe('string');
  expect(JSON.parse(body as string)).toMatchObject({
    S_SOU_FULL_INDEX: '研发',
    S_SOU_WORK_CITY: '765',
    cvNumber: auth.resumeNumber,
    pageIndex: 1,
    pageSize: 20,
  });
  for (const [, options] of fetcher.mock.calls) {
    const headers = new Headers(options?.headers);
    expect(headers.has('cookie')).toBe(false);
    expect(headers.has('user-agent')).toBe(false);
    expect(headers.has('x-zp-client-id')).toBe(false);
  }
  session.disconnect();
});

it.each([
  'https://evil.test/c/i/resume/preview-standardnode',
  'not-url',
  'https://fe-api.zhaopin.com/c/i/search/positions',
])('忽略非认证请求 %s', (url) => {
  expect(zhilianSessionFromHome({ ...request, url }, search)).toBeUndefined();
});

it.each([
  { ...request, postData: '{}' },
  { ...request, postData: JSON.stringify({ ...auth, rt: 'different-secret' }) },
  { ...request, url: `${request.url}&at=another-secret` },
  { ...request, url: request.url.replace('&rt=fixture-rt', '') },
])('不拼接不完整或不一致的上下文，也不泄漏原文', (input) => {
  try {
    zhilianSessionFromHome(input, search);
    throw new Error('Expected failure');
  } catch (error) {
    expect(error).toMatchObject({
      category: 'session_unavailable',
      reason: 'auth_context_missing',
    });
    expect(String(error)).not.toMatch(/fixture-at|secret|preview-standardnode/);
  }
});
