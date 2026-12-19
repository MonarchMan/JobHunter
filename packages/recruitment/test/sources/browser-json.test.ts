import {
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

/** 仅模拟已捕获的列表和分页，不启动浏览器或访问真实企业。 */
function request(responseShape: SourceJsonResponseShape): SourcePageCollectionRequest {
  return {
    sourceKey: 'fixture.intern',
    requestId: 'browser-json',
    url: 'https://example.org/jobs/list',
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
      { curPage: 2, pageSize: 10 },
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
    const replay = buildBrowserPageRequest(template, shape, 2, 10, 10);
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
