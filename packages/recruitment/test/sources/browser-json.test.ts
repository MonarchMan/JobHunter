import { readSample, offlineSources } from './offline-http.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import {
  meituanListResponseSchema,
  neteaseListSchema,
  browserListMethod,
  buildBrowserPageRequest,
  collectBrowserList,
  isBrowserJsonShape,
  readListResponse,
  type BrowserListPage,
} from '@jobhunter/recruitment';
import {
  SourceError,
  type SourceJsonResponseShape,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it, vi } from 'vitest';

const huaweiCampus = 'https://career.huawei.com/cn/campus-recruitment-job-list';

/** 仅模拟已捕获的列表和分页，不启动浏览器或访问真实企业。 */
function request(responseShape: SourceJsonResponseShape): SourcePageCollectionRequest {
  return {
    sourceKey: responseShape === 'huawei-campus' ? 'huawei.campus' : 'fixture.intern',
    requestId: 'browser-json',
    url: responseShape === 'huawei-campus' ? huaweiCampus : 'https://example.org/jobs/list',
    allowedHosts: ['example.org'],
    signal: new AbortController().signal,
    timeoutMs: 1000,
    maximumPages: 3,
    maximumResponseBytes: 1024,
    listEndpointPath: '/api/jobs',
    responseShape,
  };
}

const template = { url: 'https://example.org/api/jobs', body: {}, headers: {} };

describe('浏览器 JSON 企业协议', () => {
  it.each([
    ['netease.intern', 'netease/mixed/page-1.json', 'https://hr.163.com/job-list.html'],
    ['meituan.intern', 'meituan/list-page-1.json', 'https://zhaopin.meituan.com/web/campus'],
  ] as const)('%s 跨页重复只计实收编号，禁止据此推断下架', async (key, file, url) => {
    const sample = await readSample(file);
    const netease = key === 'netease.intern';
    const schema = netease ? neteaseListSchema : meituanListResponseSchema;
    const rows = schema.parse(sample).data.list.slice(0, netease ? 1 : 2);
    const duplicate = rows.at(-1);
    if (!duplicate) throw new Error('缺少实习职位样本');
    const expectedCount = rows.length + 1;
    const offline = offlineSources(createFirstPartySourceComposition());
    const { jobs, complete } = await offline.discover(key, {
      ...offline.context(key, undefined, netease ? {} : { pageSize: 2 }),
      page: {
        snapshot: () => Promise.reject(new Error('意外的页面导航')),
        collect(request) {
          if (netease) expect(request.minimumRequestIntervalMs).toBe(5000);
          else expect(request.pageSize).toBe(2);
          return Promise.resolve({
            coverage: 'complete',
            pages: [rows, [duplicate]].map((records, index) => ({
              page: index + 1,
              url,
              records,
              total: expectedCount,
              capturedAt: index,
            })),
            diagnostics: {
              reason: null,
              retryable: false,
              expectedCount,
              discoveredCount: rows.length,
              expectedPages: 2,
              fetchedPages: 2,
              duplicateIds: 1,
              totalChanged: false,
              absenceReliable: false,
            },
          });
        },
      },
    });
    expect(jobs).toHaveLength(rows.length);
    expect(complete).toMatchObject({
      coverage: 'complete',
      discoveredCount: rows.length,
      diagnostics: { reason: null, duplicateIds: 1, absenceReliable: false },
    });
  });
  it('华为重放分页保留实习场景，B 站同步两个职类字段且不附加城市', () => {
    const body = { jobType: 'CR', recruitmentType: ['INTERN'], recruitScenarioTag: 'CAMPUS' };
    const ids = ['JFC1', 'JFC10'];
    for (const page of [1, 2]) {
      const offset = (page - 1) * 100;
      expect(
        buildBrowserPageRequest({ ...template, body }, 'huawei-campus', page, offset, 100, ids)
          .body,
      ).toEqual({ ...body, categoryList: ids, pageSize: 100, curPage: page });
      const target = buildBrowserPageRequest(template, 'bilibili-intern', page, offset, 100, [
        '01',
        '13',
      ]);
      expect(target.body).toEqual({
        pageSize: 100,
        pageNum: page,
        postCode: ['01', '13'],
        postCodeList: ['01', '13'],
      });
    }
    expect(body).not.toHaveProperty('categoryList');
  });

  it('拒绝原型键、非字符串和专用驱动，不构造默认 POST', () => {
    for (const key of ['constructor', '__proto__', 'toString', ['xiaomi-jobs'], 'moka-public-jobs'])
      expect(isBrowserJsonShape(key)).toBe(false);
    expect(() => buildBrowserPageRequest(template, 'didi-moka', 1, 0)).toThrow(SourceError);
  });

  it.each([
    ['ats-job-posts', { offset: 10, limit: 10 }, { data: { job_post_list: [], count: 10 } }, 0],
    [
      'alibaba-campus',
      { pageIndex: 2, pageSize: 10 },
      { content: { datas: [], totalCount: 10 } },
      0,
    ],
    [
      'huawei-campus',
      { curPage: 2, pageSize: 10, jobType: 'CR', recruitmentType: [] },
      { data: { result: [], pageVO: { totalRows: '10' } } },
      200,
    ],
    [
      'meituan-jobs',
      { page: { pageNo: 2, pageSize: 10 } },
      { data: { list: [], page: { totalCount: 10 } } },
      0,
    ],
    ['qihoo360-jobs', { page: 2, limit: 10 }, { data: [], count: 10 }, 0],
    ['xiaomi-jobs', {}, { data: { list: [], total: 10 } }, 0],
    ['netease-jobs', { currentPage: 2, pageSize: 10 }, { data: { list: [], total: 10 } }, 200],
  ] as const)('%s 重放后校验分页和空集合成功证据', (shape, expected, data, code) => {
    const captured =
      shape === 'huawei-campus'
        ? { ...template, body: { jobType: 'CR', recruitmentType: [] } }
        : template;
    const replay = buildBrowserPageRequest(captured, shape, 2, 10, 10);
    const method = shape === 'xiaomi-jobs' ? 'GET' : 'POST';
    expect(browserListMethod(shape)).toBe(method);
    expect(replay.method).toBe(method);
    expect(replay.body).toMatchObject(expected);
    if (shape === 'xiaomi-jobs') expect(replay.url).toBe(template.url + '?pageNum=2&pageSize=10');
    if (shape === 'ats-job-posts') expect(replay.url).toBe(template.url + '?offset=10&limit=10');
    const response = { url: replay.url, status: 200, requestBody: replay.body };
    const read = (body: unknown, page = 2): BrowserListPage =>
      readListResponse({ ...response, body }, request(shape), page, 10);
    expect(read({ ...data, code })).toMatchObject({ limit: 10, items: [], total: 10 });
    expect(() => read(data)).toThrow(SourceError);
    expect(() => read({ ...data, code }, 1)).toThrow(SourceError);
    expect(() => read({ ...data, code: -1 })).toThrow(SourceError);
    if (shape === 'netease-jobs') expect(() => read({ ...data, code: 0 })).toThrow(SourceError);
    if (shape === 'xiaomi-jobs') expect(() => read({ ...data, code: 200 })).toThrow(SourceError);
  });

  it('飞书只接受 URL 和请求体均明确且一致的分页，防止误认空列表', () => {
    const read = (query: string, requestBody: Record<string, unknown>): BrowserListPage =>
      readListResponse(
        {
          url: template.url + '?' + query,
          requestBody,
          status: 200,
          body: { code: 0, data: { job_post_list: [], count: 0 } },
        },
        request('ats-job-posts'),
        1,
        0,
      );
    const valid = 'offset=0&limit=100';
    expect(read(valid, { offset: '0', limit: 100 })).toMatchObject({ total: 0, offset: 0 });
    for (const query of [
      'limit=100',
      'offset=&limit=100',
      valid + '&offset=0',
      valid + '&limit=10',
    ])
      expect(() => read(query, { offset: 0, limit: 100 })).toThrow(/pagination/);
    for (const body of [
      { offset: 0 },
      { limit: 100 },
      { offset: null, limit: 100 },
      { offset: false, limit: 100 },
      { offset: 100, limit: 100 },
      { offset: 0, limit: 10 },
    ])
      expect(() => read(valid, body)).toThrow(/pagination/);
  });

  it('华为官网默认校招只提交校园场景，实习入口还必须明确限定 INTERN', () => {
    const read = (intern: boolean, extra: Record<string, unknown>): BrowserListPage =>
      readListResponse(
        {
          url: template.url,
          status: 200,
          requestBody: {
            curPage: 1,
            pageSize: 10,
            jobType: 'CR',
            recruitScenarioTag: 'CAMPUS',
            ...extra,
          },
          body: { code: 200, data: { result: [], pageVO: { totalRows: 0, curPage: 1 } } },
        },
        {
          ...request('huawei-campus'),
          sourceKey: intern ? 'huawei.intern' : 'huawei.campus',
          url: intern ? huaweiCampus + '?recruitmentType=INTERN' : huaweiCampus,
        },
        1,
        0,
      );
    expect(read(false, {})).toMatchObject({ total: 0 });
    expect(read(true, { recruitmentType: ['INTERN'] })).toMatchObject({ total: 0 });
    expect(() => read(true, {})).toThrow(/招聘入口/);
    expect(() => read(false, { recruitmentType: null })).toThrow(/招聘入口/);
    expect(() => read(false, { recruitScenarioTag: 'SOCIAL', recruitmentType: [] })).toThrow(
      /招聘入口/,
    );
  });

  it.each([
    ['huawei.intern', huaweiCampus + '?recruitmentType=INTERN', ['INTERN'], []],
    ['huawei.campus', huaweiCampus, [], ['INTERN']],
  ] as const)('华为 %s 空页也要验证实际请求范围和回传页码', (sourceKey, url, valid, other) => {
    const source = { ...request('huawei-campus'), sourceKey, url };
    const read = (recruitmentType: unknown, jobType = 'CR', curPage = 1): BrowserListPage =>
      readListResponse(
        {
          url: template.url,
          status: 200,
          requestBody: { curPage: 1, pageSize: 10, recruitmentType, jobType },
          body: { code: 200, data: { result: [], pageVO: { totalRows: 0, curPage } } },
        },
        source,
        1,
        0,
      );
    expect(read(valid)).toMatchObject({ total: 0 });
    for (const scope of [other, undefined, 'INTERN', ['INTERN', 'OTHER']])
      expect(() => read(scope)).toThrow(/招聘入口/);
    expect(() => read(valid, 'SR')).toThrow(/招聘入口/);
    expect(() => read(valid, 'CR', 2)).toThrow(/页码/);
  });

  it.each(['bilibili-campus', 'bilibili-social', 'bilibili-intern'] as const)(
    '%s 仅允许本渠道筛选并单独识别匿名会话失效',
    (shape) => {
      const types = [shape === 'bilibili-intern' ? '0' : '3'];
      const requestBody = {
        pageNum: 1,
        pageSize: 10,
        recruitType: shape === 'bilibili-campus' ? 1 : 0,
        workTypeList: types,
        positionTypeList: types,
        positionName: '',
        postCode: [],
        postCodeList: [],
        workLocationList: [],
        deptCodeList: [],
        practiceTypes: [],
        onlyHotRecruit: 0,
      };
      const read = (code: number, positionName = ''): BrowserListPage =>
        readListResponse(
          {
            url: template.url,
            status: 200,
            requestBody: { ...requestBody, positionName },
            body: { code, data: { list: [], total: 0, size: 0 } },
          },
          request(shape),
          1,
          0,
        );
      expect(read(0)).toMatchObject({ limit: 10, total: 0 });
      expect(() => read(0, '研发')).toThrow(SourceError);
      expect(() => read(-101)).toThrow(expect.objectContaining({ category: 'access_blocked' }));
    },
  );

  it('拒绝丢失业务集团的阿里社招列表', () => {
    const source = request('alibaba-campus');
    const response = {
      url: template.url,
      status: 200,
      requestBody: { pageSize: 10, pageIndex: 1, circleCodes: ['other'] },
      body: { success: true, content: { datas: [], totalCount: 0 } },
    };
    expect(() =>
      readListResponse(response, { ...source, url: source.url + '?circleCodes=group' }, 1, 0),
    ).toThrow(/业务集团/);
  });

  it.each([
    ['xiaomi-jobs', 'jobPostId'],
    ['meituan-jobs', 'jobUnionId'],
  ] as const)('%s 缺失发布身份不回退到通用 id', async (shape, id) => {
    const source = request(shape);
    const items = [{ id: 'same', [id]: 'a' }, { id: 'same', [id]: 'b' }, { id: 'c' }];
    const captured = { items, total: 3, limit: 10, offset: null };
    const read = vi.fn<() => Promise<BrowserListPage>>().mockResolvedValue(captured);
    const result = await collectBrowserList(source, captured, read, () => source.url);
    expect(read).toHaveBeenCalledTimes(shape === 'meituan-jobs' ? 1 : 0);
    expect(result.pages[0]?.records.map((row) => row.id)).toEqual(['a', 'b']);
    expect(result).toMatchObject({
      coverage: 'partial',
      diagnostics: { reason: 'missing_job_identity', duplicateIds: 0, absenceReliable: false },
    });
  });
});
