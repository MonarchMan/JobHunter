import { assertExamples } from '../../../../scripts/test/examples.js';
import { expect, it, vi, type Mock } from 'vitest';
import type { PlatformRowObserver } from '@jobhunter/recruitment/platform-contracts';
import {
  LiepinRecommendationHttpSession,
  liepinCookieHeader,
  liepinRequestHeaders,
} from '../../src/platform/connectors/liepin/liepin.js';
import { classifyLiepinBrowserResponse } from '../../src/platform/connectors/liepin/liepin-browser.js';

assertExamples([
  [200, 'text/html', '<title>短信验证</title>', 'access_blocked', 'verification_required'],
  [200, 'text/html', '<title>安全验证</title>', 'access_blocked', 'verification_required'],
  [200, 'text/html', '<title>用户登录</title>', 'access_blocked', 'redirect_login'],
  [200, 'text/html', '<title>猎聘</title>', 'parse_changed', 'content_type'],
  [429, 'text/html', '', 'rate_limited', null],
  [503, 'text/html', '', 'upstream_error', null],
] as const)('浏览器列表响应 %s %s %s 保留失败类型', (status, mime, body, category, reason) => {
  expect(classifyLiepinBrowserResponse(status, mime, body, true)).toMatchObject({
    businessCode: null,
    evidence: { httpStatus: status },
    category,
    reason,
  });
});

const signal = new AbortController().signal;
const url = 'https://www.liepin.com/job/1980000001.shtml';
const row = {
  job: {
    jobId: 80000001,
    title: '开发工程师',
    link: url,
    dq: '成都',
    salary: '面议',
    requireEduLevel: '本科',
  },
  comp: { compId: 123, compName: '测试企业' },
};
const posting = {
  '@type': 'JobPosting',
  title: '开发工程师',
  url,
  identifier: { propertyID: 'liepin.com', value: '80000001' },
  hiringOrganization: { name: '测试企业', sameAs: 'https://www.liepin.com/company/123/' },
  description: '负责业务系统开发、编写单元测试和维护技术文档。',
};
const template = {
  url: 'https://api-c.liepin.com/api/com.liepin.csearch.home-recommend-job-new',
  body: JSON.stringify({
    data: {
      operateKind: 'LOGIN',
      sortType: 'PC_STU_HP_NEW',
      selectedExpect: '{}',
      existFallbackResult: false,
    },
  }),
};

/** 依据真实搜索信封构造脱敏样本，推荐模板仍使用独立测试。 */
const searchTemplate = {
  url: 'https://api-c.liepin.com/api/com.liepin.searchfront4c.pc-search-job',
  body: JSON.stringify({
    data: {
      mainSearchPcConditionForm: {
        key: 'AI应用开发',
        currentPage: 0,
        pageSize: 40,
        city: '410',
        dq: '410',
      },
      passThroughForm: { scene: 'input', skId: '', fkId: '', ckId: 'sample', suggest: null },
    },
  }),
};

assertExamples([
  {
    sameAs: posting.hiringOrganization.sameAs,
    name: posting.hiringOrganization.name,
    recovered: true,
  },
  { sameAs: undefined, name: posting.hiringOrganization.name, recovered: false },
  {
    sameAs: 'https://example.com/company/123/',
    name: posting.hiringOrganization.name,
    recovered: false,
  },
  { sameAs: posting.hiringOrganization.sameAs, name: '另一家公司', recovered: false },
])('搜索缺公司 ID 时仅从匹配职位的官方公司链接补齐 %#', async ({ sameAs, name, recovered }) => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        flag: 1,
        data: {
          data: { jobCardList: [{ ...row, comp: { compName: row.comp.compName } }] },
          pagination: { currentPage: 0, pageSize: 40, totalPage: 1, hasNext: false },
          passThroughData: { scene: 'input', skId: '', fkId: '', ckId: 'fixture' },
        },
      }),
    )
    .mockImplementation(() =>
      Promise.resolve(
        new Response(
          `<script type="application/ld+json">${JSON.stringify({ ...posting, hiringOrganization: { name, sameAs } })}</script>`,
          { headers: { 'content-type': 'text/html' } },
        ),
      ),
    );
  const session = new LiepinRecommendationHttpSession({
    template: searchTemplate,
    expectedKeyword: 'AI应用开发',
    readHeaders: () => Promise.resolve({}),
    fetch: fetcher,
  });
  const observe = vi.fn<PlatformRowObserver>();
  const batch = await session.readNext(signal, observe);
  // 缺编号的搜索卡片仍可到详情补齐，不能提前记为跳过。
  expect(observe.mock.calls).toEqual([[batch.candidates[0], 1]]);
  expect(observe.mock.calls[0]?.[0]).toBe(batch.candidates[0]);
  expect(session.detailEvidence('job:1980000001')).toEqual({ internalId: '80000001' });
  expect(batch.candidates[0]).not.toHaveProperty('internalId');
  expect(batch).toMatchObject({
    candidates: [{ externalCompanyId: '' }],
    skippedMissingCompanyId: 0,
  });
  const detail = (): ReturnType<LiepinRecommendationHttpSession['readDetail']> =>
    session.readDetail('job:1980000001', signal);
  if (recovered) {
    await expect(detail()).resolves.toMatchObject({
      externalCompanyId: '123',
      company: row.comp.compName,
      companyVerifiedFromDetail: true,
    });
  } else {
    await expect(detail()).rejects.toMatchObject({ reason: 'detail_company_identity_unavailable' });
    await expect(detail()).rejects.toMatchObject({ reason: 'detail_company_identity_unavailable' });
  }
});

it('搜索从零页开始，保持关键词并消费服务端分页与关联上下文', async () => {
  const response = (page: number): Response =>
    Response.json({
      flag: 1,
      data: {
        data: {
          jobCardList: [
            {
              ...row,
              job: {
                ...row.job,
                jobId: 80000001 + page,
                link: `https://www.liepin.com/job/${String(1980000001 + page)}.shtml`,
              },
            },
          ],
        },
        pagination: { currentPage: page, pageSize: 40, totalPage: 2, hasNext: page === 0 },
        passThroughData: { scene: 'input', skId: `next-${String(page)}`, fkId: '', ckId: 'sample' },
      },
    });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(response(0))
    .mockResolvedValueOnce(response(1));
  const session = new LiepinRecommendationHttpSession({
    template: searchTemplate,
    expectedKeyword: 'AI应用开发',
    readHeaders: () => Promise.resolve({}),
    fetch: fetcher,
  });
  expect(await session.readNext(signal)).toMatchObject({
    hasMore: true,
    candidates: [{ externalJobId: 'job:1980000001' }],
  });
  expect(await session.readNext(signal)).toMatchObject({
    hasMore: false,
    candidates: [{ externalJobId: 'job:1980000002' }],
  });
  const secondBody = fetcher.mock.calls[1]?.[1]?.body;
  if (typeof secondBody !== 'string') throw new Error('Missing request body');
  expect(JSON.parse(secondBody)).toMatchObject({
    data: {
      mainSearchPcConditionForm: { key: 'AI应用开发', currentPage: 1, pageSize: 40 },
      passThroughForm: { skId: 'next-0' },
    },
  });
  await expect(session.readNext(signal)).rejects.toMatchObject({ category: 'session_unavailable' });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

assertExamples([
  ['partial', null],
  ['full', 'duplicate_list'],
  ['conflict', 'list_identity_conflict'],
  ['company', 'list_identity_conflict'],
  ['within-page', 'list_duplicate_in_page'],
  ['unknown-url', 'list_job_url'],
] as const)('关键词续页对 %s 使用对应的身份处理', async (mode, reason) => {
  const next = {
    ...row,
    job: {
      ...row.job,
      jobId: row.job.jobId + 1,
      link: 'https://www.liepin.com/job/1980000002.shtml',
    },
  };
  const rows =
    mode === 'partial'
      ? [row, next]
      : mode === 'full'
        ? [row]
        : mode === 'conflict'
          ? [{ ...row, job: { ...row.job, jobId: row.job.jobId + 1 } }, next]
          : mode === 'company'
            ? [{ ...row, comp: { ...row.comp, compId: 456 } }, next]
            : mode === 'within-page'
              ? [next, next]
              : [{ ...next, job: { ...next.job, link: 'https://example.com/job/2' } }];
  const response = (currentPage: number, jobCardList: typeof rows): Response =>
    Response.json({
      flag: 1,
      data: {
        data: { jobCardList },
        pagination: { currentPage, pageSize: 40, totalPage: 2, hasNext: currentPage === 0 },
        passThroughData: { scene: 'input', skId: '', fkId: '', ckId: 'fixture' },
      },
    });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(response(0, [row]))
    .mockResolvedValueOnce(response(1, rows));
  const session = new LiepinRecommendationHttpSession({
    template: searchTemplate,
    expectedKeyword: 'AI应用开发',
    readHeaders: () => Promise.resolve({}),
    fetch: fetcher,
  });
  await session.readNext(signal);
  const observe = vi.fn<PlatformRowObserver>();
  if (reason) {
    await expect(session.readNext(signal, observe)).rejects.toMatchObject({
      category: 'parse_changed',
      reason,
      evidence: { httpStatus: 200, pageIndex: 1, rowCount: rows.length },
    });
    expect(observe).not.toHaveBeenCalled();
  } else {
    const batch = await session.readNext(signal, observe);
    expect(batch).toMatchObject({
      hasMore: false,
      receivedCount: 2,
      candidates: [{ externalJobId: 'job:1980000002' }],
    });
    expect(observe.mock.calls).toEqual([
      [
        {
          externalJobId: 'job:1980000001',
          title: '开发工程师',
          company: '测试企业',
          sourceUrl: 'https://www.liepin.com/job/1980000001.shtml',
        },
        1,
        'duplicate',
      ],
      [batch.candidates[0], 2],
    ]);
    expect(observe.mock.calls[1]?.[0]).toBe(batch.candidates[0]);
  }
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('列表缺失公司 ID 时从详情核对的公司身份约束后续分页', async () => {
  const list = (currentPage: number, compId: number | null): Response =>
    Response.json({
      flag: 1,
      data: {
        data: { jobCardList: [{ ...row, comp: { ...row.comp, compId } }] },
        pagination: { currentPage, pageSize: 40, totalPage: 2, hasNext: currentPage === 0 },
        passThroughData: { scene: 'input', skId: '', fkId: '', ckId: 'sample' },
      },
    });
  const session = new LiepinRecommendationHttpSession({
    template: searchTemplate,
    expectedKeyword: 'AI应用开发',
    browserResponse: vi
      .fn()
      .mockResolvedValueOnce(list(0, null))
      .mockResolvedValueOnce(
        new Response(`<script type="application/ld+json">${JSON.stringify(posting)}</script>`, {
          headers: { 'content-type': 'text/html' },
        }),
      )
      .mockResolvedValueOnce(list(1, 456)),
  });
  await session.readNext(signal);
  await expect(session.readDetail('job:1980000001', signal)).resolves.toMatchObject({
    externalCompanyId: '123',
  });
  await expect(session.readNext(signal)).rejects.toMatchObject({
    reason: 'list_identity_conflict',
  });
});

it('下一页超过身份上限时保留官网翻页证据并停止发请求', async () => {
  let page = 0;
  const browserResponse = vi.fn(() => {
    const currentPage = page++;
    // 首批少一条，第 20 批后只剩一个身份名额。
    const jobCardList = Array.from({ length: currentPage === 0 ? 99 : 100 }, (_, index) => {
      const jobId = 1 + currentPage * 100 + index;
      return {
        ...row,
        job: { ...row.job, jobId, link: `https://www.liepin.com/job/${String(jobId)}.shtml` },
      };
    });
    return Promise.resolve(
      Response.json({
        flag: 1,
        data: {
          data: { jobCardList },
          pagination: { currentPage, pageSize: 100, totalPage: 25, hasNext: true },
          passThroughData: { scene: 'input', skId: '', fkId: '', ckId: 'sample' },
        },
      }),
    );
  });
  const session = new LiepinRecommendationHttpSession({
    template: {
      ...searchTemplate,
      body: searchTemplate.body.replace('"pageSize":40', '"pageSize":100'),
    },
    expectedKeyword: 'AI应用开发',
    browserResponse,
  });
  for (let index = 0; index < 19; index++)
    expect((await session.readNext(signal)).capacityReached).toBeUndefined();
  await expect(session.readNext(signal)).resolves.toMatchObject({
    hasMore: true,
    capacityReached: true,
  });
  await expect(session.readNext(signal)).rejects.toMatchObject({ category: 'session_unavailable' });
  expect(browserResponse).toHaveBeenCalledTimes(20);
});

it('搜索模板关键词错配、非首页或推荐接口不得通过初始化', () => {
  for (const invalid of [
    template,
    { ...searchTemplate, body: searchTemplate.body.replace('AI应用开发', 'Python') },
    { ...searchTemplate, body: searchTemplate.body.replace('"currentPage":0', '"currentPage":1') },
  ]) {
    expect(
      () =>
        new LiepinRecommendationHttpSession({
          template: invalid,
          expectedKeyword: 'AI应用开发',
          readHeaders: () => Promise.resolve({}),
        }),
    ).toThrow();
  }
});

it('搜索返回错误页码或者空页仍声明有下一页时拒绝推进', async () => {
  for (const page of [0, 1]) {
    const session = new LiepinRecommendationHttpSession({
      template: searchTemplate,
      expectedKeyword: 'AI应用开发',
      readHeaders: () => Promise.resolve({}),
      fetch: vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({
          flag: 1,
          data: {
            data: { jobCardList: [] },
            pagination: { currentPage: page, pageSize: 40, totalPage: 2, hasNext: true },
            passThroughData: { scene: 'input', skId: '', fkId: '', ckId: 'sample' },
          },
        }),
      ),
    });
    await expect(session.readNext(signal)).rejects.toMatchObject({ category: 'parse_changed' });
  }
});

it('搜索 lptjob 卡片允许缺省学历，详情仍核对完整 JSON-LD 身份', async () => {
  const link = 'https://www.liepin.com/lptjob/80000001';
  const { requireEduLevel: _education, ...job } = row.job;
  void _education;
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        flag: 1,
        data: {
          data: { jobCardList: [{ ...row, job: { ...job, link } }] },
          pagination: { currentPage: 0, pageSize: 40, totalPage: 1, hasNext: false },
          passThroughData: { scene: 'input', skId: '', fkId: '', ckId: 'sample' },
        },
      }),
    )
    .mockResolvedValueOnce(
      new Response(
        `<script type="application/ld+json">${JSON.stringify({ ...posting, url: link, datePosted: '2026-10-20T13:16:41+08:00' })}</script>`,
        { headers: { 'content-type': 'text/html' } },
      ),
    );
  const session = new LiepinRecommendationHttpSession({
    template: searchTemplate,
    expectedKeyword: 'AI应用开发',
    readHeaders: () => Promise.resolve({}),
    fetch: fetcher,
  });
  expect(await session.readNext(signal)).toMatchObject({
    candidates: [{ externalJobId: 'lptjob:80000001', education: '' }],
  });
  expect(await session.readDetail('lptjob:80000001', signal)).toMatchObject({
    description: posting.description,
    publishedAt: Date.parse('2026-10-20T05:16:41Z'),
  });
});

/** 合成 JSON 和 HTML 替身，不需要浏览器或真实账号。 */
function fixture(
  list: unknown = { flag: 1, data: { data: [], addData: [row], hasNextPage: true } },
  detail: unknown = posting,
): {
  session: LiepinRecommendationHttpSession;
  fetcher: Mock<typeof fetch>;
  readHeaders: Mock<(target: string) => Promise<{ cookie: string; 'x-xsrf-token': string }>>;
} {
  let now = 0;
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(list))
    .mockResolvedValueOnce(
      new Response(`<script type="application/ld+json">${JSON.stringify(detail)}</script>`, {
        headers: { 'content-type': 'text/html' },
      }),
    );
  const readHeaders = vi.fn((target: string) =>
    Promise.resolve({
      cookie: target === url ? 'detail=private-detail' : 'api=private-api',
      'x-xsrf-token': 'private-token',
    }),
  );
  const session = new LiepinRecommendationHttpSession({
    template,
    fetch: fetcher,
    readHeaders,
    now: () => (now += 5001),
  });
  return { session, fetcher, readHeaders };
}

it('猎聘 HTTP 在读取认证上下文后按请求申请许可，正文读取结束或重定向时释放', async () => {
  const steps: string[] = [];
  const session = new LiepinRecommendationHttpSession({
    template,
    readHeaders() {
      steps.push('headers');
      return Promise.resolve({});
    },
    network: {
      async run(_signal, operation) {
        steps.push('acquire');
        try {
          return await operation();
        } finally {
          steps.push('release');
        }
      },
    },
    fetch(target) {
      steps.push('fetch');
      if (target === url) return Promise.resolve(new Response(null, { status: 302 }));
      const payload = { flag: 1, data: { data: [row], addData: [], hasNextPage: false } };
      // 禁止提前预取，只有连接器确实读取正文才触发 pull。
      const stream = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            steps.push('body');
            controller.enqueue(new TextEncoder().encode(JSON.stringify(payload)));
            controller.close();
          },
        },
        { highWaterMark: 0 },
      );
      return Promise.resolve(
        new Response(stream, { headers: { 'content-type': 'application/json' } }),
      );
    },
  });
  await session.readNext(signal);
  expect(steps.splice(0)).toEqual(['headers', 'acquire', 'fetch', 'body', 'release']);
  await expect(session.readDetail('job:1980000001', signal)).rejects.toMatchObject({
    category: 'access_blocked',
  });
  expect(steps).toEqual(['headers', 'acquire', 'fetch', 'release']);
});

it('猎聘 HTTP 排队不消耗请求预算，认证和传输共享 20 秒，耗尽后不重试', async () => {
  vi.useFakeTimers();
  try {
    // 1、Node 原生超时不受虚拟时钟控制，使用相同的取消语义推进时间。
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const deadline = new AbortController();
      setTimeout(() => {
        deadline.abort(new DOMException('timeout', 'TimeoutError'));
      }, ms);
      return deadline.signal;
    });
    const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
    const sent: number[] = [];
    const session = new LiepinRecommendationHttpSession({
      template,
      async readHeaders() {
        await wait(1_000);
        return {};
      },
      network: {
        async run(caller, operation) {
          await wait(25_000);
          caller.throwIfAborted();
          return operation();
        },
      },
      fetch(target, init) {
        sent.push(performance.now());
        if (target === template.url)
          return Promise.resolve(
            Response.json({ flag: 1, data: { data: [row], addData: [], hasNextPage: false } }),
          );
        return new Promise<Response>((_resolve, reject) => {
          const active = init?.signal;
          active?.addEventListener('abort', () => {
            reject(active.reason instanceof Error ? active.reason : new Error('unexpected abort'));
          });
        });
      },
    });
    const list = session.readNext(signal);
    await vi.advanceTimersByTimeAsync(26_000);
    await list;
    // 2、读取认证头 1 秒，申请名额等待 25 秒，留给详情传输的时间仍为 19 秒。
    const detail = session.readDetail('job:1980000001', signal);
    const timeout = expect(detail).rejects.toMatchObject({
      category: 'network_error',
      reason: 'request_timeout',
    });
    await vi.advanceTimersByTimeAsync(45_000);
    await timeout;
    expect(sent).toEqual([26_000, 52_000]);
  } finally {
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});

it('合并补充推荐并核验 JSON-LD，详情不携带 API 专用头', async () => {
  const { session, fetcher, readHeaders } = fixture();
  const batch = await session.readNext(signal);
  expect(batch).toMatchObject({
    hasMore: true,
    candidates: [{ externalJobId: 'job:1980000001', externalCompanyId: '123' }],
  });
  expect(await session.readDetail('job:1980000001', signal)).toMatchObject({
    description: posting.description,
  });
  expect(readHeaders.mock.calls.map((call) => call[0])).toEqual([template.url, url]);
  expect(fetcher.mock.calls[1]?.[1]).toMatchObject({
    redirect: 'manual',
    headers: { accept: 'text/html', cookie: 'detail=private-detail' },
  });
  expect(fetcher.mock.calls[1]?.[1]?.headers).not.toHaveProperty('x-xsrf-token');
  expect(JSON.stringify(batch)).not.toContain('private-');
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('首次 LOGIN、续批 UP 保留查询与排序，末批之后不再请求', async () => {
  const { session, fetcher } = fixture();
  fetcher
    .mockReset()
    .mockResolvedValueOnce(
      Response.json({ flag: 1, data: { data: [row], addData: [], hasNextPage: true } }),
    )
    .mockResolvedValueOnce(
      Response.json({
        flag: 1,
        data: {
          data: [
            {
              ...row,
              job: {
                ...row.job,
                jobId: 80000002,
                link: 'https://www.liepin.com/job/1980000002.shtml',
              },
            },
          ],
          addData: [],
          hasNextPage: false,
        },
      }),
    );
  await session.readNext(signal);
  expect(await session.readNext(signal)).toMatchObject({
    hasMore: false,
    candidates: [{ externalJobId: 'job:1980000002' }],
  });
  expect(
    fetcher.mock.calls.map((call) => {
      const body = call[1]?.body;
      if (typeof body !== 'string') throw new Error('Missing request body');
      return JSON.parse(body) as unknown;
    }),
  ).toEqual([
    JSON.parse(template.body) as unknown,
    {
      data: {
        operateKind: 'UP',
        sortType: 'PC_STU_HP_NEW',
        selectedExpect: '{}',
        existFallbackResult: false,
      },
    },
  ]);
  await expect(session.readNext(signal)).rejects.toMatchObject({ category: 'session_unavailable' });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('猎聘按传入配置执行间隔，连接器不写死平台下限', async () => {
  // 1、真实时钟下放行与 fetch 回调可能跨毫秒边界；用受控时钟验证完整间隔。
  vi.useFakeTimers();
  try {
    const calledAt: number[] = [];
    const fetcher = vi.fn<typeof fetch>().mockImplementation((target) => {
      calledAt.push(Date.now());
      return Promise.resolve(
        target === template.url
          ? Response.json({ flag: 1, data: { data: [row], addData: [], hasNextPage: false } })
          : new Response(`<script type="application/ld+json">${JSON.stringify(posting)}</script>`, {
              headers: { 'content-type': 'text/html' },
            }),
      );
    });
    const session = new LiepinRecommendationHttpSession({
      template,
      fetch: fetcher,
      requestIntervalMs: 1000,
      readHeaders: () => Promise.resolve({ cookie: 'session=private' }),
    });
    await session.readNext(signal);
    const detail = session.readDetail('job:1980000001', signal);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(detail).resolves.toMatchObject({
      externalJobId: 'job:1980000001',
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    const [first, second] = calledAt;
    if (first === undefined || second === undefined) throw new Error('Missing request timestamps');
    expect(second - first).toBeGreaterThanOrEqual(1000);
  } finally {
    vi.useRealTimers();
  }
}, 4000);

it('跨批重复身份冻结且不请求旧详情', async () => {
  const { session, fetcher } = fixture();
  fetcher
    .mockReset()
    .mockImplementation(() =>
      Promise.resolve(
        Response.json({ flag: 1, data: { data: [row], addData: [], hasNextPage: true } }),
      ),
    );
  await session.readNext(signal);
  await expect(session.readNext(signal)).rejects.toMatchObject({ category: 'parse_changed' });
  await expect(session.readDetail('job:1980000001', signal)).rejects.toMatchObject({
    category: 'session_unavailable',
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('Cookie 按域、路径、过期和同名优先级匹配，不复用浏览器特征头', () => {
  const cookie = {
    name: 'sid',
    value: 'root',
    domain: '.liepin.com',
    path: '/',
    expires: -1,
    secure: true,
  };
  expect(
    liepinCookieHeader(
      [
        cookie,
        { ...cookie, value: 'job', path: '/job' },
        { ...cookie, value: 'other', domain: 'api-c.liepin.com' },
        { ...cookie, value: 'expired', expires: 1 },
        { ...cookie, value: 'bad;value' },
        { ...cookie, value: 'prefix', path: '/jo' },
      ],
      url,
      2000,
    ),
  ).toBe('sid=job; sid=root');
  expect(liepinCookieHeader([cookie], 'https://evil.test/job/1', 0)).toBe('');
  expect(
    liepinRequestHeaders({
      Cookie: 'secret',
      Accept: 'application/json',
      'User-Agent': 'browser',
      'X-XSRF-TOKEN': 'token',
    }),
  ).toEqual({ accept: 'application/json', 'x-xsrf-token': 'token' });
});

assertExamples([
  ['detail_job_id', { ...posting, identifier: { propertyID: 'liepin.com', value: '999' } }],
  [
    'detail_company_id',
    {
      ...posting,
      hiringOrganization: { name: '测试企业', sameAs: 'https://www.liepin.com/company/999/' },
    },
  ],
  [
    'detail_company_name_and_id',
    {
      ...posting,
      hiringOrganization: { name: '另一家公司', sameAs: 'https://www.liepin.com/company/999/' },
    },
  ],
  [
    'detail_company_url',
    {
      ...posting,
      hiringOrganization: {
        ...posting.hiringOrganization,
        sameAs: 'https://www.liepin.com/company/123',
      },
    },
  ],
  ['detail_url', { ...posting, url: 'https://evil.test/job/1980000001.shtml' }],
  ['detail_title', { ...posting, title: '不同职位' }],
  ['detail_posting_schema', { ...posting, description: '<p>未经支持的正文</p>' }],
  ['detail_posting_schema', { ...posting, description: '' }],
] as const)('详情异常 %s 冻结，不能入库或重试', async (reason, detail) => {
  const { session, fetcher } = fixture(undefined, detail);
  await session.readNext(signal);
  await expect(session.readDetail('job:1980000001', signal)).rejects.toMatchObject({
    category: 'parse_changed',
    reason,
  });
  await expect(session.readDetail('job:1980000001', signal)).rejects.toMatchObject({
    category: 'session_unavailable',
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('公司链接匹配时接受不同展示名称并沿用列表公司名', async () => {
  const { session } = fixture(undefined, {
    ...posting,
    hiringOrganization: { ...posting.hiringOrganization, name: '测试企业有限公司' },
  });
  await session.readNext(signal);
  await expect(session.readDetail('job:1980000001', signal)).resolves.toMatchObject({
    company: row.comp.compName,
    externalCompanyId: String(row.comp.compId),
    description: posting.description,
  });
});

it('重复页和异常空页不能冒充成功', async () => {
  for (const rows of [[], [row, row]]) {
    const { session } = fixture({ flag: 1, data: { data: rows, addData: [], hasNextPage: true } });
    await expect(session.readNext(signal)).rejects.toMatchObject({ category: 'parse_changed' });
  }
});

assertExamples([
  [{ flag: 1, data: { data: [], hasNextPage: true } }, 'list_extra'],
  [{ flag: 1, data: { data: 'private-secret', addData: [], hasNextPage: true } }, 'list_main'],
  [{ flag: 1, data: { data: [], addData: [], hasNextPage: 'private-secret' } }, 'list_pagination'],
  [
    {
      flag: 1,
      data: { data: [{ ...row, job: { ...row.job, title: '' } }], addData: [], hasNextPage: false },
    },
    'list_job',
  ],
  [
    {
      flag: 1,
      data: {
        data: [{ ...row, comp: { ...row.comp, compName: '' } }],
        addData: [],
        hasNextPage: false,
      },
    },
    'list_company',
  ],
  [{ flag: 1, data: { data: [], addData: [], hasNextPage: true } }, 'list_empty'],
] as const)('列表结构异常只输出固定 %s 诊断，不泄漏原始值', async (body, stage) => {
  const { session } = fixture(body);
  await expect(session.readNext(signal)).rejects.toMatchObject({
    category: 'parse_changed',
    reason: stage,
    message: `Platform request failed: parse_changed [liepin:${stage}]`,
  });
});

it('推荐流缺公司身份按主列表与补充列表的合并位置报告，保留公开链接', async () => {
  const missing = {
    job: { ...row.job, jobId: 80000002, link: 'https://www.liepin.com/a/500.shtml' },
    comp: { compName: '某科技公司' },
  };
  const { session, fetcher } = fixture({
    flag: 1,
    data: { data: [row], addData: [missing], hasNextPage: false },
  });
  const observe = vi.fn<PlatformRowObserver>();
  const batch = await session.readNext(signal, observe);
  expect(batch).toMatchObject({
    candidates: [{ externalJobId: 'job:1980000001' }],
    skippedMissingCompanyId: 1,
  });
  expect(observe.mock.calls).toEqual([
    [batch.candidates[0], 1],
    [
      {
        externalJobId: 'a:500',
        title: '开发工程师',
        company: '某科技公司',
        sourceUrl: 'https://www.liepin.com/a/500.shtml',
      },
      2,
      'missing_company',
    ],
  ]);
  expect(JSON.stringify(batch)).not.toContain('某科技公司');
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('已知缺公司身份计数排除，未知类型仍报错', async () => {
  const missing = { ...row, comp: { ...row.comp, compId: null } };
  expect(
    await fixture({
      flag: 1,
      data: { data: [missing], addData: [], hasNextPage: false },
    }).session.readNext(signal),
  ).toMatchObject({ candidates: [], skippedMissingCompanyId: 1 });
  await expect(
    fixture({
      flag: 1,
      data: {
        data: [{ ...row, comp: { compName: '测试企业', compId: {} } }],
        addData: [],
        hasNextPage: false,
      },
    }).session.readNext(signal),
  ).rejects.toMatchObject({ category: 'parse_changed' });
});

it('未知业务码保留代码但不泄露原始文本或重试', async () => {
  const { session, fetcher } = fixture({ flag: 0, code: '-1400', msg: 'private-token' });
  await expect(session.readNext(signal)).rejects.toMatchObject({
    category: 'upstream_error',
    businessCode: -1400,
    evidence: { httpStatus: 200 },
  });
  await expect(session.readNext(signal)).rejects.not.toThrow('private-token');
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('重定向登录墙不跟随，不向新目标携带 Cookie', async () => {
  const { session, fetcher } = fixture();
  await session.readNext(signal);
  fetcher
    .mockReset()
    .mockResolvedValue(
      new Response(null, { status: 302, headers: { location: 'https://wow.liepin.com/login' } }),
    );
  await expect(session.readDetail('job:1980000001', signal)).rejects.toMatchObject({
    category: 'access_blocked',
    businessCode: null,
    evidence: { httpStatus: 302 },
    reason: 'redirect_login',
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('详情 GET 的已知瞬时断线可在同一批次有界恢复', async () => {
  const { session, fetcher, readHeaders } = fixture();
  await session.readNext(signal);
  const failure = Object.assign(new Error('private-url?token=secret'), { code: 'ECONNRESET' });
  fetcher
    .mockReset()
    .mockRejectedValueOnce(failure)
    .mockResolvedValueOnce(
      new Response(`<script type="application/ld+json">${JSON.stringify(posting)}</script>`, {
        headers: { 'content-type': 'text/html' },
      }),
    );
  await expect(session.readDetail('job:1980000001', signal)).resolves.toMatchObject({
    description: posting.description,
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(readHeaders).toHaveBeenCalledTimes(3);
});

it('详情网络故障预算耗尽后保留固定底层原因，不泄露异常原文', async () => {
  const { session, fetcher } = fixture();
  await session.readNext(signal);
  fetcher
    .mockReset()
    .mockRejectedValue(
      Object.assign(new Error('private-url?token=secret'), { code: 'UND_ERR_SOCKET' }),
    );
  const error: unknown = await session
    .readDetail('job:1980000001', signal)
    .catch((e: unknown) => e);
  expect(error).toMatchObject({ category: 'network_error', reason: 'socket_closed' });
  expect(error instanceof Error ? error.message : '').toContain(
    'liepin:detail;reason=socket_closed;code=UND_ERR_SOCKET;name=Error;attempts=3',
  );
  expect(error instanceof Error ? error.message : '').not.toContain('private-url');
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('列表 POST 和未知异常不做网络重试', async () => {
  const list = fixture();
  list.fetcher
    .mockReset()
    .mockRejectedValue(Object.assign(new Error('private-cookie'), { code: 'ECONNRESET' }));
  await expect(list.session.readNext(signal)).rejects.toMatchObject({
    category: 'network_error',
    reason: 'connection_reset',
  });
  expect(list.fetcher).toHaveBeenCalledTimes(1);
  const detail = fixture();
  await detail.session.readNext(signal);
  detail.fetcher.mockReset().mockRejectedValue(new TypeError('private-cookie'));
  await expect(detail.session.readDetail('job:1980000001', signal)).rejects.toMatchObject({
    category: 'network_error',
    reason: 'unknown',
  });
  expect(detail.fetcher).toHaveBeenCalledTimes(1);
});

it('详情重试退避可取消，取消后不再发送 HTTP', async () => {
  const { session, fetcher } = fixture();
  await session.readNext(signal);
  fetcher
    .mockReset()
    .mockRejectedValue(Object.assign(new Error('private-cookie'), { code: 'ECONNRESET' }));
  const controller = new AbortController();
  const pending = session.readDetail('job:1980000001', controller.signal);
  // 1、确认首次详情已失败并进入退避，再从调用方取消本次操作。
  await vi.waitFor(() => {
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ category: 'session_unavailable' });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

assertExamples([
  ['<title>安全中心-风险提示</title>', 'access_blocked', 'verification_required'],
  ['<title>职位详情</title>', 'parse_changed', 'detail_posting_missing'],
  [
    '<script>const template = "<div>该职位已暂停招聘</div>"</script>',
    'parse_changed',
    'detail_posting_missing',
  ],
  ['<script type="application/ld+json">{</script>', 'parse_changed', 'detail_jsonld_invalid'],
  [
    `<script type="application/ld+json">${JSON.stringify(posting)}</script>`.repeat(2),
    'parse_changed',
    'detail_posting_multiple',
  ],
] as const)('区分验证、缺失和损坏的详情 HTML', async (html, category, reason) => {
  const { session, fetcher } = fixture();
  await session.readNext(signal);
  fetcher
    .mockReset()
    .mockResolvedValue(new Response(html, { headers: { 'content-type': 'text/html' } }));
  await expect(session.readDetail('job:1980000001', signal)).rejects.toMatchObject({
    category,
    businessCode: null,
    evidence: { httpStatus: 200 },
    reason,
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

assertExamples([
  ['<title>短信验证</title>', true],
  ['<title> 猎聘安全中心 - 手机短信验证 </title>', true],
  ['<title>安全中心-风险提示</title><body>短信验证</body>', false],
  ['<script>const title = "<title>短信验证</title>"</script><title>人机验证</title>', false],
] as const)('浏览器和 HTTP 对列表与详情仅在官网标题明确时标记短信验证 %s', async (html, sms) => {
  const expected = {
    category: 'access_blocked',
    reason: 'verification_required',
    businessCode: null,
    evidence: { httpStatus: 200, ...(sms ? { verificationMethod: 'sms' } : {}) },
  };
  for (const list of [true, false]) {
    const error = classifyLiepinBrowserResponse(200, 'text/html', html, list);
    expect(error).toMatchObject(expected);
    expect(error?.evidence?.verificationMethod).toBe(sms ? 'sms' : undefined);
    const { session, fetcher } = fixture();
    if (!list) await session.readNext(signal);
    fetcher
      .mockReset()
      .mockResolvedValue(new Response(html, { headers: { 'content-type': 'text/html' } }));
    const result = list ? session.readNext(signal) : session.readDetail('job:1980000001', signal);
    await expect(result).rejects.toMatchObject(expected);
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
});

it('职位名和正文中的短信验证关键词不触发拦截', () => {
  const html = '<title>短信验证开发工程师</title><body>短信验证</body>';
  expect(classifyLiepinBrowserResponse(200, 'text/html', html, false)).toBeUndefined();
});

it('暂停招聘的详情不冻结连接，后续有效职位仍可读取', async () => {
  const nextUrl = 'https://www.liepin.com/job/1980000002.shtml';
  const next = { ...row, job: { ...row.job, jobId: 80000002, link: nextUrl } };
  const { session, fetcher } = fixture({
    flag: 1,
    data: { data: [row, next], addData: [], hasNextPage: false },
  });
  await session.readNext(signal);
  const nextPosting = {
    ...posting,
    url: nextUrl,
    identifier: { ...posting.identifier, value: '80000002' },
  };
  const headers = { 'content-type': 'text/html' };
  fetcher
    .mockReset()
    .mockResolvedValueOnce(new Response('<div>该职位已暂停招聘</div>', { headers }))
    .mockResolvedValueOnce(
      new Response(`<script type="application/ld+json">${JSON.stringify(nextPosting)}</script>`, {
        headers,
      }),
    );
  await expect(session.readDetail('job:1980000001', signal)).rejects.toMatchObject({
    reason: 'job_paused',
  });
  await expect(session.readDetail('job:1980000002', signal)).resolves.toMatchObject({
    description: posting.description,
  });
});

assertExamples([
  ['https://www.liepin.com/job/1980000002.shtml?token=secret', 'redirect_job'],
  ['https://www.liepin.com/security/verify?token=secret', 'redirect_challenge'],
  ['https://safe.liepin.com/v/intercept/verifysms?token=secret', 'verification_required'],
  ['https://safe.liepin.com/v/intercept/verifySms/?token=secret', 'verification_required'],
  ['https://safe.liepin.com/v/intercept/verifySms/other', 'redirect_challenge'],
  ['https://safe.liepin.com.evil.test/v/intercept/verifysms', 'redirect_external'],
  ['https://www.liepin.com/other?target=/v/intercept/verifysms', 'redirect_internal_other'],
  ['https://safe.liepin.com/v/intercept/other?token=secret', 'redirect_challenge'],
  ['https://www.liepin.com/other?token=secret', 'redirect_internal_other'],
  ['https://evil.test/steal?token=secret', 'redirect_external'],
  ['/job/1980000002.shtml', 'redirect_job'],
  [null, 'redirect_missing_location'],
  ['http://[', 'redirect_invalid_location'],
])('302 只保留固定脱敏目标类型：%s', async (location, reason) => {
  const { session, fetcher } = fixture();
  await session.readNext(signal);
  const headers = location === null ? {} : { location };
  fetcher.mockReset().mockResolvedValue(new Response(null, { status: 302, headers }));
  await expect(session.readDetail('job:1980000001', signal)).rejects.toMatchObject({
    category: 'access_blocked',
    businessCode: null,
    reason,
    evidence: {
      httpStatus: 302,
      ...(reason === 'verification_required' ? { verificationMethod: 'sms' } : {}),
    },
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('任意模板、未观察详情和取消均不会发网络请求', async () => {
  expect(
    () =>
      new LiepinRecommendationHttpSession({
        template: { ...template, url: 'https://evil.test' },
        readHeaders: () => Promise.resolve({}),
      }),
  ).toThrow('[liepin:template]');
  const { session, fetcher } = fixture();
  await expect(session.readDetail('unknown', signal)).rejects.toMatchObject({
    category: 'session_unavailable',
  });
  expect(fetcher).not.toHaveBeenCalled();
  const other = fixture();
  await expect(other.session.readNext(AbortSignal.abort())).rejects.toMatchObject({
    category: 'session_unavailable',
  });
  expect(other.fetcher).not.toHaveBeenCalled();
});

it('非 JSON、超限或登录壳正文不误报成功', async () => {
  const { session, fetcher } = fixture();
  fetcher
    .mockReset()
    .mockResolvedValue(new Response('登录', { headers: { 'content-type': 'text/html' } }));
  await expect(session.readNext(signal)).rejects.toMatchObject({ category: 'parse_changed' });
  const next = fixture();
  next.fetcher.mockReset().mockResolvedValue(
    new Response(' '.repeat(2 * 1024 * 1024 + 1), {
      headers: { 'content-type': 'application/json' },
    }),
  );
  await expect(next.session.readNext(signal)).rejects.toMatchObject({ category: 'parse_changed' });
});
