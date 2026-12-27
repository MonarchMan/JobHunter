import { assertExamples } from '../../../../scripts/test/examples.js';
import { fixtureIndustry } from '../fixtures/industry-packages.js';
import { composeSourceRuntime } from '../../src/sources/catalog/runtime.js';
import { describe, expect, it, vi } from 'vitest';
import {
  AdapterRegistry,
  assertFixtureContainsNoSensitiveContent,
  assertPublicCollectionStrategy,
  canonicalizeOfficialUrl,
  collectDiscovery,
  createExternalIdFingerprint,
  FetchSourceHttpClient,
  sourceTransport,
  validProbe,
  SourceError,
  TokenBucketSourceRateLimitGate,
  type SourceHttpResponse,
} from '../../src/source-core/index.js';
import { discoverNumberedPages } from '@jobhunter/recruitment/source-contracts';

describe('TokenBucketSourceRateLimitGate', () => {
  it('paces each source independently and preserves FIFO order', async ({ signal }) => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    try {
      const gate = new TokenBucketSourceRateLimitGate(
        new Map([
          ['source-a', { requestsPerMinute: 60_000, burst: 1 }],
          ['source-b', { requestsPerMinute: 60_000, burst: 1 }],
        ]),
      );
      await gate.beforeRequest({ sourceKey: 'source-a', signal });
      const order: number[] = [];
      const second = gate
        .beforeRequest({ sourceKey: 'source-a', signal })
        .then(() => order.push(2));
      const third = gate.beforeRequest({ sourceKey: 'source-a', signal }).then(() => order.push(3));

      await expect(gate.beforeRequest({ sourceKey: 'source-b', signal })).resolves.toBeUndefined();
      expect(gate.queuedCount('source-a')).toBe(2);
      await vi.advanceTimersByTimeAsync(1);
      await second;
      expect(order).toEqual([2]);
      await vi.advanceTimersByTimeAsync(1);
      await third;
      expect(order).toEqual([2, 3]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('removes cancelled requests from a source queue', async ({ signal }) => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    try {
      const gate = new TokenBucketSourceRateLimitGate(
        new Map([['source-a', { requestsPerMinute: 60, burst: 1 }]]),
      );
      await gate.beforeRequest({
        sourceKey: 'source-a',
        signal: signal,
      });
      const abort = new AbortController();
      const waiting = gate.beforeRequest({ sourceKey: 'source-a', signal: abort.signal });
      expect(gate.queuedCount()).toBe(1);
      abort.abort();
      await expect(waiting).rejects.toMatchObject({ category: 'temporary' });
      expect(gate.queuedCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('source identity, URL and registry policy', () => {
  it('preserves canonical SPA detail routes while removing tracking parameters', () => {
    expect(
      canonicalizeOfficialUrl(
        'https://campus.jd.com/#/details?utm_source=test&type=present&id=4864',
        ['campus.jd.com'],
      ),
    ).toBe('https://campus.jd.com/#/details?id=4864&type=present');
  });

  it('creates versioned deterministic fallback IDs', () => {
    const input = {
      sourceKey: 'fixture',
      algorithmVersion: 'v1',
      parts: { title: 'Agent Engineer', locations: ['北京'], department: null },
    } as const;
    expect(createExternalIdFingerprint(input)).toBe(createExternalIdFingerprint(input));
    expect(createExternalIdFingerprint(input)).toMatch(/^fp:v1:[0-9a-f]{64}$/);
  });

  it('removes session and tracking data and rejects unofficial URLs', () => {
    expect(
      canonicalizeOfficialUrl(
        'https://careers.example.com/jobs/1;jsessionid=abc?b=2&utm_source=x&a=1#top',
        ['careers.example.com'],
      ),
    ).toBe('https://careers.example.com/jobs/1?a=1&b=2');
    expect(
      canonicalizeOfficialUrl('http://careers.example.com:5000/jobs/1?utm_source=x', [
        'careers.example.com',
      ]),
    ).toBe('http://careers.example.com:5000/jobs/1');
    expect(() =>
      canonicalizeOfficialUrl('ftp://careers.example.com/jobs/1', ['careers.example.com']),
    ).toThrow(SourceError);
    expect(() =>
      canonicalizeOfficialUrl('http://user@careers.example.com/jobs/1', ['careers.example.com']),
    ).toThrow(SourceError);
    expect(() =>
      canonicalizeOfficialUrl('https://evil.example/jobs/1', ['careers.example.com']),
    ).toThrow(SourceError);
  });

  it('validates registration, unique keys and source configuration', () => {
    const { adapter } = composeSourceRuntime([fixtureIndustry('fixture', 71)]).registry.resolve(
      'fixture.intern',
      {},
    );
    const registry = new AdapterRegistry();
    registry.register(adapter);
    expect(registry.resolve('fixture.intern', {}).config).toEqual({});
    expect(() => {
      registry.register(adapter);
    }).toThrow(/Duplicate adapter key/);
    expect(() => registry.resolve('fixture.intern', { unexpected: true })).toThrow(
      /configuration is invalid/,
    );
    expect(() => {
      registry.resolve('missing', {});
    }).toThrow(/No adapter is registered/);
  });

  it('rejects authenticated or challenge-bypassing collection strategies and sensitive fixtures', () => {
    expect(() => {
      assertPublicCollectionStrategy({
        requiresLogin: true,
        usesSessionCookie: false,
        bypassesChallenge: false,
      });
    }).toThrow(/prohibited/);
    expect(() => {
      assertFixtureContainsNoSensitiveContent('Authorization: Bearer secret');
    }).toThrow(/sensitive material/);
  });
});

/** 构造测试输入或执行断言的辅助逻辑。 */
function request(
  client: FetchSourceHttpClient,
  overrides: Partial<{ signal: AbortSignal }> = {},
): Promise<SourceHttpResponse<unknown>> {
  return client.request({
    sourceKey: 'fixture',
    requestId: 'request-1',
    url: 'https://careers.example.com/jobs',
    allowedHosts: ['careers.example.com'],
    signal: overrides.signal ?? new AbortController().signal,
    responseType: 'json',
    timeoutMs: 1_000,
    maximumResponseBytes: 64,
  });
}

/** 构造测试输入或执行断言的辅助逻辑。 */
function fetchReturning(response: Response): typeof fetch {
  return () => Promise.resolve(response);
}

describe('FetchSourceHttpClient', () => {
  it('子站及其重定向均按注册来源限流', async ({ signal }) => {
    const keys: string[] = [];
    const permits: string[] = [];
    const client = new FetchSourceHttpClient({
      async runRequest(key, _signal, send) {
        permits.push(key);
        try {
          return await send();
        } finally {
          permits.push('released');
        }
      },
      rateLimitGate: {
        beforeRequest: ({ sourceKey }) => {
          keys.push(sourceKey);
          return Promise.resolve();
        },
      },
      fetchImplementation: () =>
        Promise.resolve(
          keys.length === 1
            ? new Response(null, { status: 302, headers: { location: '/second' } })
            : new Response('{}'),
        ),
    });
    await sourceTransport('registered', client).http.request({
      sourceKey: 'portal',
      requestId: 'check',
      url: 'https://careers.example.com/jobs',
      allowedHosts: ['careers.example.com'],
      signal: signal,
      responseType: 'json',
    });
    expect(keys).toEqual(['registered', 'registered']);
    expect(permits).toEqual(['registered', 'released', 'registered', 'released']);
  });
  it('首屏探活只豁免主动截断，其他分页异常仍失败', () => {
    const pages = [
      {
        page: 1,
        url: 'https://careers.example.com',
        capturedAt: 0,
        total: 2,
        records: [{ id: 'one' }],
      },
    ];
    expect(
      validProbe({
        pages,
        coverage: 'partial',
        diagnostics: { reason: 'maximum_pages_reached', retryable: false },
      }),
    ).toBe(true);
    expect(
      validProbe({
        pages,
        coverage: 'partial',
        diagnostics: { reason: 'pagination_not_advanced', retryable: false },
      }),
    ).toBe(false);
  });
  it('returns bounded JSON and applies the project request headers', async () => {
    let received: RequestInit | undefined;
    const fetchImplementation: typeof fetch = (_input, init) => {
      received = init;
      return Promise.resolve(
        new Response(JSON.stringify({ jobs: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    };
    const client = new FetchSourceHttpClient({
      fetchImplementation,
    });
    await expect(request(client)).resolves.toMatchObject({ body: { jobs: [] } });
    expect(new Headers(received?.headers).get('user-agent')).toContain('JobHunter');
    expect(new Headers(received?.headers).get('x-jobhunter-request-id')).toBe('request-1');
  });

  assertExamples([
    [403, 'access_blocked'],
    [404, 'not_found'],
    [405, 'temporary'],
    [500, 'temporary'],
  ] as const)('classifies HTTP %i as %s', async (status, category) => {
    const client = new FetchSourceHttpClient({
      fetchImplementation: fetchReturning(new Response('', { status })),
    });
    await expect(request(client)).rejects.toMatchObject({ category });
  });

  it('preserves Retry-After and refuses verification pages or oversized bodies', async ({
    signal,
  }) => {
    const response = new Response('busy', { status: 429, headers: { 'retry-after': '60' } });
    const limited = new FetchSourceHttpClient({ fetchImplementation: fetchReturning(response) });
    const rateLimitError: unknown = await request(limited).catch((error: unknown) => error);
    expect(rateLimitError).toBeInstanceOf(SourceError);
    expect(rateLimitError).toMatchObject({ category: 'rate_limited' });
    expect(response.bodyUsed).toBe(true);
    if (rateLimitError instanceof SourceError) {
      expect(rateLimitError.retryAfterAt).not.toBeNull();
    }

    const challenged = new FetchSourceHttpClient({
      fetchImplementation: fetchReturning(new Response('请完成验证码')),
    });
    await expect(
      challenged.request({
        sourceKey: 'fixture',
        requestId: 'request-2',
        url: 'https://careers.example.com/jobs',
        allowedHosts: ['careers.example.com'],
        signal: signal,
        responseType: 'text',
      }),
    ).rejects.toMatchObject({ category: 'access_blocked' });

    const oversized = new FetchSourceHttpClient({
      fetchImplementation: fetchReturning(new Response('x'.repeat(100), { status: 200 })),
    });
    await expect(request(oversized)).rejects.toMatchObject({ category: 'parse_changed' });
    const declared = new Response('too large', { headers: { 'content-length': '100' } });
    await expect(
      request(new FetchSourceHttpClient({ fetchImplementation: fetchReturning(declared) })),
    ).rejects.toMatchObject({ category: 'parse_changed' });
    expect(declared.bodyUsed).toBe(true);
  });

  it('does not mistake verification terms in JSON job descriptions for access challenges', async () => {
    const body = { data: [{ description: '安全验证' }] };
    const client = new FetchSourceHttpClient({
      fetchImplementation: fetchReturning(Response.json(body)),
    });
    await expect(request(client)).resolves.toMatchObject({ body });
  });

  it.each([
    ['<main>光学算法工程师</main>', false],
    ['', true],
    ['<main>访问验证</main>', true],
    ['<main>我们需要确认您是人类</main>', true],
    ['<main>请输入验证码</main>', true],
    ['<form><input placeholder="验证码"></form>', true],
    ['<div class="h-captcha"></div>', true],
    ['<iframe src="/captcha"></iframe>', true],
  ] as const)('公开页含静态验证码资源时仍识别可见验证内容 %s', async (content, blocked) => {
    const html = `<html><head><title>企业招聘</title><script src="/js/captcha.js"></script></head>
      <body>${content}<div id="user-login-dialog-wrapper" style="display: none;">
        <input id="loginCaptchaInput" placeholder="验证码">
      </div></body></html>`;
    const client = new FetchSourceHttpClient({
      fetchImplementation: fetchReturning(new Response(html)),
    });
    const result = client.request({
      sourceKey: 'fixture',
      requestId: 'request-html',
      url: 'https://careers.example.com/jobs',
      allowedHosts: ['careers.example.com'],
      signal: new AbortController().signal,
      responseType: 'text',
    });
    if (blocked) await expect(result).rejects.toMatchObject({ category: 'access_blocked' });
    else await expect(result).resolves.toMatchObject({ body: html });
  });

  it('propagates cancellation without attempting to bypass it', async () => {
    const fetchImplementation: typeof fetch = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        if (init?.signal?.aborted) {
          reject(new Error('aborted'));
          return;
        }
        init?.signal?.addEventListener(
          'abort',
          () => {
            reject(new Error('aborted'));
          },
          { once: true },
        );
      });
    const client = new FetchSourceHttpClient({
      fetchImplementation,
    });
    const abort = new AbortController();
    const pending = request(client, { signal: abort.signal });
    abort.abort();
    await expect(pending).rejects.toMatchObject({ category: 'temporary' });
  });
});

/** 以独立样本模拟原始页长，未预期的下一页请求直接失败。 */
function scan(
  pages: (string | null)[][],
  maximum = 1000,
  navigation?: boolean[],
): ReturnType<typeof collectDiscovery> {
  return collectDiscovery(
    discoverNumberedPages(
      new AbortController().signal,
      2,
      (page) => {
        const rows = pages[page - 1];
        if (!rows) throw new Error('Unexpected page');
        return Promise.resolve({
          total: page === 1 ? 1 : 7,
          ...(navigation ? { hasNext: navigation[page - 1] === true } : {}),
          jobs: rows.map((id) =>
            id ? { externalJobId: id, sourceUrl: 'https://example.com/', raw: { id } } : null,
          ),
        });
      },
      maximum,
    ),
  );
}

describe('官网分页证据', () => {
  it('重叠页和参考总数变化不影响后续职位，实际空页才结束满页列表', async () => {
    expect(await scan([['a', 'b'], ['b', 'c'], ['a', 'b'], []])).toMatchObject({
      ids: ['a', 'b', 'c'],
      completion: {
        coverage: 'complete',
        pages: 4,
        diagnostics: { duplicateIds: 3, totalChanged: true, absenceReliable: false },
      },
    });
  });
  it('相邻满页乱序重复、截断与缺失身份分别提供证据', async () => {
    expect(
      (
        await scan([
          ['a', 'b'],
          ['b', 'a'],
        ])
      ).completion.diagnostics?.reason,
    ).toBe('pagination_not_advanced');
    expect((await scan([['a', 'b']], 1)).completion.diagnostics?.reason).toBe(
      'maximum_pages_reached',
    );
    expect(await scan([['a', null], ['b']])).toMatchObject({
      ids: ['a', 'b'],
      completion: {
        coverage: 'partial',
        diagnostics: { reason: 'missing_job_identity', absenceReliable: false },
      },
    });
  });
  it('官网明确的下一页和末页标记优先于页长', async () => {
    expect(await scan([['a'], ['b', 'c']], 2, [true, false])).toMatchObject({
      ids: ['a', 'b', 'c'],
      completion: { coverage: 'complete', pages: 2 },
    });
  });
});
