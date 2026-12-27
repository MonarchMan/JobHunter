import type { Page } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import type {
  SourcePageCollectionRequest,
  SourcePageCollection,
} from '@jobhunter/recruitment/source-contracts';
import { collectMokaJobs } from '../../src/sources/shared/moka/browser.js';
import { invokeMoka } from '../../src/sources/shared/moka/native.js';
import { invokeDjiList } from '../../src/sources/companies/dji/native.js';
import { mokaEntry } from '../../src/sources/shared/moka/protocol.js';
import { mokaSemiconductorFixture as fixture } from '../fixtures/semiconductor.js';
import { readMokaPublicPage } from '../../src/sources/shared/moka/public-page.js';

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn().mockResolvedValue(undefined) }));
/** 同一页面的公开列表与详情合成响应，不加载真实浏览器。 */
function harness(): {
  page: Record<
    'goto' | 'url' | 'waitForFunction' | 'close' | 'isClosed' | 'evaluate' | 'on' | 'off',
    ReturnType<typeof vi.fn>
  >;
  request: SourcePageCollectionRequest;
  run: () => Promise<SourcePageCollection>;
} {
  const request: SourcePageCollectionRequest = {
    sourceKey: 'cambricon.intern',
    requestId: 'fixture',
    url: mokaEntry('cambricon.intern'),
    allowedHosts: ['app.mokahr.com'],
    signal: new AbortController().signal,
    timeoutMs: 1000,
    maximumPages: 2,
    maximumResponseBytes: 1024 * 1024,
    pageSize: 50,
    listEndpointPath: '/api/outer/ats-apply/website/jobs/v2',
    responseShape: 'moka-public-jobs',
  };
  const page = {
    on: vi.fn(),
    off: vi.fn(),
    goto: vi.fn().mockResolvedValue(undefined),
    url: vi.fn().mockReturnValue(request.url),
    waitForFunction: vi.fn().mockResolvedValue({
      dispose: vi.fn(),
    }),
    close: vi.fn().mockResolvedValue(undefined),
    isClosed: vi.fn().mockReturnValue(false),
    evaluate: vi.fn().mockImplementation((_fn: unknown, input: { operation: string }) =>
      Promise.resolve(
        input.operation === 'list'
          ? {
              jobStats: { orgId: 'cambricon', total: 1 },
              jobs: [{ ...fixture, jobDescription: undefined }],
            }
          : fixture,
      ),
    ),
  };
  return { page, request, run: () => collectMokaJobs(page as unknown as Page, request) };
}
describe('semiconductor Moka anonymous browser lifecycle', () => {
  it('自有域名门户只在声明的源站取数，重定向到其他租户时停止', async () => {
    const h = harness();
    const request = {
      ...h.request,
      sourceKey: 'metax.campus',
      url: 'https://recruitment.metax-tech.com/campus-recruitment/metax-tech/58131#/jobs',
      allowedHosts: ['recruitment.metax-tech.com'],
    };
    await expect(collectMokaJobs(h.page as unknown as Page, request)).rejects.toMatchObject({
      category: 'access_blocked',
    });
    expect(h.page.evaluate).not.toHaveBeenCalled();
    expect(h.page.close).toHaveBeenCalledOnce();
  });

  it('中兴只回查当前项目的详情，实习与校招仍共享分页证据', async () => {
    const h = harness();
    const entry = mokaEntry('zte.intern');
    h.page.url.mockReturnValue(entry);
    const intern = {
      ...fixture,
      orgId: 'zte',
      commitment: null,
      projectFolder: { name: '实习生招聘', id: 100076448 },
    };
    const graduate = {
      ...intern,
      id: '018f0000-0000-4000-8000-000000009012',
      projectFolder: { name: '应届生招聘', id: 100022014 },
    };
    h.page.evaluate
      .mockResolvedValueOnce({
        jobStats: { orgId: 'zte', total: 2 },
        jobs: [graduate, intern].map((row) => ({ ...row, jobDescription: null })),
      })
      .mockResolvedValueOnce(intern);
    const list = await collectMokaJobs(h.page as unknown as Page, {
      ...h.request,
      sourceKey: 'zte.intern',
      url: entry,
    });
    expect(h.page.evaluate).toHaveBeenCalledTimes(2);
    expect(h.page.evaluate.mock.calls[1]?.[1]).toMatchObject({
      operation: 'detail',
      id: intern.id,
    });
    expect(list.pages[0]?.records).toMatchObject([
      { id: graduate.id, category: 'campus' },
      { id: intern.id, category: 'internship', officialBodyChecked: true },
    ]);
    expect(list.diagnostics?.discoveredCount).toBe(2);
  });

  it.each([
    ['2026-08-31T09:30:07', undefined, '2026-08-31T01:30:07Z'],
    [undefined, '2026-10-16T17:56:54', '2026-10-16T09:56:54Z'],
  ])('Moka 回查正文时保留列表或详情的发布时间 %s / %s', async (list, detail, expected) => {
    const h = harness();
    h.page.evaluate
      .mockResolvedValueOnce({
        jobStats: { orgId: 'cambricon', total: 1 },
        jobs: [{ ...fixture, jobDescription: null, publishedAt: list }],
      })
      .mockResolvedValueOnce({ ...fixture, publishedAt: detail });
    const result = await h.run();
    expect(result.pages[0]?.records[0]?.publishedAtMs).toBe(Date.parse(expected));
    expect(h.page.evaluate).toHaveBeenCalledTimes(2);
  });

  it('隐藏职能只发一次列表请求，不反查职位，探活不携带条件', async () => {
    const h = harness();
    const first = fixture;
    const second = { ...fixture, id: '018f0000-0000-4000-8000-000000009012' };
    const result = (jobs: (typeof fixture)[]): unknown => ({
      jobs,
      jobStats: { orgId: 'cambricon', total: jobs.length },
    });
    h.page.evaluate
      .mockResolvedValueOnce(result([second, first]))
      .mockResolvedValueOnce(result([first]));
    const request = { ...h.request, categoryIds: ['265707'] };
    const list = await collectMokaJobs(h.page as unknown as Page, request);
    expect(list.pages[0]?.records.map((row) => row.categoryId)).toEqual([undefined, undefined]);
    expect(h.page.evaluate.mock.calls[0]?.[1]).toMatchObject({ categoryIds: ['265707'] });
    await collectMokaJobs(h.page as unknown as Page, { ...request, probe: true });
    expect(h.page.evaluate.mock.calls).toHaveLength(2);
    expect(h.page.evaluate.mock.calls[1]?.[1]).not.toHaveProperty('categoryIds');
  });
  it('客户端只向新版列表发送 zhinengIds，保留分页步长', async () => {
    const post = vi.fn().mockResolvedValue({});
    const factory = vi.fn(() => ({ post }));
    const client = Object.assign(() => ({ default: factory }), {
      m: { '0wyxq0': vi.fn() },
    });
    vi.stubGlobal('__jobhunterMokaRequire', client);
    vi.stubGlobal('__jobhunterDjiRequire', client);
    const options = { page: 2, limit: 50, categoryIds: ['31', '42'] };
    try {
      await invokeDjiList({ ...options, channel: 'campus' });
      await invokeMoka({
        ...options,
        operation: 'list',
        orgId: 'amec',
        siteId: '4362',
        site: 'campus',
      });
      expect(post).toHaveBeenCalledTimes(2);
      for (const [body] of post.mock.calls) {
        expect(body).toMatchObject({ zhinengIds: ['31', '42'], offset: 50, limit: 50 });
        expect(body).not.toHaveProperty('zhineng');
      }
      vi.stubGlobal('__jobhunterMokaRequire', Object.assign(client, { m: { L6B4yH: vi.fn() } }));
      await invokeMoka({
        ...options,
        operation: 'list',
        orgId: 'amec',
        siteId: '28371',
        site: 'social',
      });
      expect(factory.mock.calls).toEqual(Array(3).fill(['/api/outer/ats-apply/website/jobs/v2']));
      expect(post.mock.calls[2]?.[0]).toMatchObject({
        zhinengIds: ['31', '42'],
        siteId: '28371',
        offset: 50,
        limit: 50,
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it.each(['response', 'requestfailed'])('官网脚本包装异常时保留 %s 失败原因', async (event) => {
    const h = harness();
    h.page.evaluate.mockImplementationOnce(() => {
      const listener = h.page.on.mock.calls.find(([name]) => name === event)?.[1] as (
        input: unknown,
      ) => void;
      listener({
        url: () => 'https://app.mokahr.com/api/outer/ats-apply/website/jobs/v2',
        status: () => 405,
        headers: () => ({}),
        failure: () => ({ errorText: 'net::ERR_INTERNET_DISCONNECTED' }),
      });
      throw new Error('脚本异常');
    });
    await expect(h.run()).rejects.toMatchObject(
      event === 'response'
        ? { category: 'temporary', message: 'Official source returned HTTP 405.' }
        : { category: 'temporary', cause: { message: 'net::ERR_INTERNET_DISCONNECTED' } },
    );
    expect(h.page.off.mock.calls).toEqual(h.page.on.mock.calls);
  });
  it('阻断页终止采集，不能继续加载客户端或误记为空列表', async () => {
    const h = harness();
    h.page.goto.mockResolvedValue({ status: () => 403 });
    await expect(h.run()).rejects.toMatchObject({
      category: 'access_blocked',
      message: 'Moka 招聘门户拒绝访问（HTTP 403）。',
    });
    expect(h.page.evaluate).not.toHaveBeenCalled();
    expect(h.page.close).toHaveBeenCalledOnce();
  });
  it('中微按列表职能筛选，补正文时不继承条件或覆盖编号', async () => {
    const h = harness();
    const key = 'amec.intern';
    const url = mokaEntry(key);
    h.page.url.mockReturnValue(url);
    const job = { ...fixture, orgId: 'amec' };
    h.page.evaluate
      .mockResolvedValueOnce({
        jobStats: { orgId: 'amec', total: 1 },
        jobs: [{ ...job, jobDescription: null, zhineng: { name: '研发', id: 31 } }],
      })
      .mockResolvedValueOnce({ ...job, zhineng: { name: '其他', id: 99 } });
    const result = await collectMokaJobs(h.page as unknown as Page, {
      ...h.request,
      sourceKey: key,
      url,
      categoryIds: ['31', '42'],
    });
    expect(h.page.evaluate.mock.calls[0]?.[1]).toMatchObject({ categoryIds: ['31', '42'] });
    expect(h.page.evaluate.mock.calls[1]?.[1]).not.toHaveProperty('categoryIds');
    expect(result.pages[0]?.records[0]?.categoryId).toBe('31');
  });
  it('按新版容量 50 读取下一页，每页沿用分类并集', async () => {
    const h = harness();
    const limit = 50;
    const key = 'amec.campus';
    const url = mokaEntry(key);
    h.page.url.mockReturnValue(url);
    const jobs = Array.from({ length: limit }, (_, i) => ({
      ...fixture,
      orgId: 'amec',
      id: `018f0000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    }));
    const jobStats = { orgId: 'amec', total: limit };
    h.page.evaluate.mockResolvedValueOnce({ jobs, jobStats }).mockResolvedValueOnce({
      jobs: [],
      jobStats,
    });
    const result = await collectMokaJobs(h.page as unknown as Page, {
      ...h.request,
      sourceKey: key,
      url,
      categoryIds: ['31', '42'],
    });
    expect(result.coverage).toBe('complete');
    expect(h.page.evaluate.mock.calls.map((args) => args[1] as unknown)).toMatchObject([
      { limit, page: 1, categoryIds: ['31', '42'] },
      { limit, page: 2, categoryIds: ['31', '42'] },
    ]);
  });
  it.each([
    ['goto', 'page.goto: net::ERR_CONNECTION_CLOSED', 'temporary'],
    ['evaluate', 'Failed to fetch', 'temporary'],
    ['evaluate', 'Official Moka client changed.', 'parse_changed'],
  ] as const)('preserves the %s cause for %s', async (method, message, category) => {
    const h = harness();
    const cause = new Error(message);
    h.page[method].mockRejectedValue(cause);
    await expect(h.run()).rejects.toMatchObject({
      category,
      cause,
      message: 'Moka official browser collection failed.',
    });
    expect(h.page.close).toHaveBeenCalledOnce();
  });
  it('uses one official session for list and required detail, strips internal fields and closes it', async () => {
    const h = harness();
    const result = await h.run();
    expect(result).toMatchObject({
      coverage: 'complete',
      diagnostics: { absenceReliable: true, expectedCount: 1 },
    });
    expect(result.pages[0]?.records[0]).toMatchObject({
      category: 'internship',
    });
    expect(result.pages[0]?.records[0]?.description).toContain('开发芯片平台');
    expect(result.pages[0]?.records[0]).not.toHaveProperty('pipelineId');
    expect(
      h.page.evaluate.mock.calls.map((args) => (args[1] as { operation: string }).operation),
    ).toEqual(['list', 'detail']);
    expect(h.page.goto).toHaveBeenCalledOnce();
    expect(h.page.close).toHaveBeenCalledOnce();
  });
  it('rejects mismatched detail, missing bodies, foreign sites and runtime failures without leaking errors', async () => {
    const mismatch = harness();
    mismatch.page.evaluate
      .mockResolvedValueOnce({
        jobStats: { orgId: 'cambricon', total: 1 },
        jobs: [{ ...fixture, jobDescription: undefined }],
      })
      .mockResolvedValueOnce({ ...fixture, id: '018f0000-0000-4000-8000-000000009019' });
    await expect(mismatch.run()).rejects.toThrow('identity');
    expect(mismatch.page.close).toHaveBeenCalledOnce();
    const empty = harness();
    empty.page.evaluate.mockResolvedValue({
      jobStats: { orgId: 'cambricon', total: 1 },
      jobs: [{ ...fixture, jobDescription: undefined }],
    });
    await expect(empty.run()).rejects.toThrow();
    expect(empty.page.close).toHaveBeenCalledOnce();
    const foreign = harness();
    foreign.request = { ...foreign.request, url: 'https://other.example/' };
    await expect(collectMokaJobs(foreign.page as unknown as Page, foreign.request)).rejects.toThrow(
      'identity',
    );
    const failed = harness();
    failed.page.evaluate.mockRejectedValue(new Error('private upstream message'));
    await expect(failed.run()).rejects.toThrow('official browser collection failed');
    expect(failed.page.close).toHaveBeenCalledOnce();
  });
});

/** 模拟已取得标题的详情页，独立控制职位信息与空白富文本的渲染结果。 */
function readBlankDetail(
  html: string,
  employment: string,
  body = '\n',
  checkMedia = false,
): Promise<SourcePageCollection> {
  const request: SourcePageCollectionRequest = {
    sourceKey: 'pwrd.social',
    requestId: 'fixture',
    url: 'https://example.com/social-recruitment/sample/123/#/job/11223344-1234-4000-8000-123456789012',
    allowedHosts: ['example.com'],
    signal: new AbortController().signal,
    timeoutMs: 1000,
    maximumPages: 1,
    maximumResponseBytes: 1024 * 1024,
    listEndpointPath: '/api/outer/ats-apply/website/jobs/v2',
    responseShape: 'moka-public-page',
    ...(checkMedia ? { mokaExpandedCards: 'verify-body' as const } : {}),
  };
  const locator = {
    first: vi.fn().mockReturnThis(),
    locator: vi.fn().mockReturnThis(),
    count: vi.fn().mockResolvedValue(0),
    waitFor: vi.fn().mockResolvedValue(undefined),
    getAttribute: vi.fn().mockResolvedValue('游戏投放'),
    evaluateAll: vi.fn().mockResolvedValue({ 职位性质: employment }),
    allTextContents: vi.fn().mockResolvedValue([employment]),
    innerText: vi.fn().mockResolvedValue(body),
    innerHTML: vi.fn().mockResolvedValue(html),
    isVisible: vi.fn().mockResolvedValue(false),
  };
  const page = {
    on: vi.fn(),
    off: vi.fn(),
    goto: vi.fn().mockResolvedValue({ ok: () => true, status: () => 200 }),
    url: () => request.url,
    getByText: () => locator,
    locator: () => locator,
    close: vi.fn().mockResolvedValue(undefined),
  };
  return readMokaPublicPage(page as unknown as Page, request);
}

describe('Moka 详情中的空白富文本', () => {
  it('仅按站点声明核对非标准占位词的详情附件', async () => {
    const ordinary = await readBlankDetail('', '全职', '待完善');
    expect(ordinary.pages[0]?.records[0]).not.toHaveProperty('hasEmbeddedBody');
    const checked = await readBlankDetail('', '全职', '待完善', true);
    expect(checked.pages[0]?.records[0]).toMatchObject({ hasEmbeddedBody: false });
  });

  it('用职位性质和空段落共同确认官方缺少正文', async () => {
    const result = await readBlankDetail('<p><br></p>', '全职');
    expect(result.pages[0]?.records[0]).toMatchObject({
      description: '暂无',
      hasEmbeddedBody: false,
    });
  });

  it.each([
    ['', '全职'],
    ['<p><br></p>', ''],
    ['<p><img src="poster.png"></p>', '全职'],
  ])('拒绝把未完成渲染或含图片的详情当作空正文 %s %s', async (html, employment) => {
    await expect(readBlankDetail(html, employment)).rejects.toMatchObject({
      category: 'parse_changed',
    });
  });
});
