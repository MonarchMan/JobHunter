import type { Page } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import type { SourcePageCollectionRequest } from '@jobhunter/recruitment/source-contracts';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { antBrowserJson, antChannel } from '../../src/sources/companies/antgroup/browser-json.js';
import { sections } from '../../src/sources/companies/icbc/catalog.js';
import { collectIcbcJobs } from '../../src/sources/companies/icbc/browser.js';
import { parseIcbcDetail, parseIcbcList } from '../../src/sources/companies/icbc/protocol.js';
import { parseUnicomPage } from '../../src/sources/companies/unicom/runtime.js';
import { parseMokaJob } from '../../src/sources/shared/moka/protocol.js';
import { mokaSemiconductorFixture } from '../fixtures/semiconductor.js';
import { offlineSources, samplePage } from './offline-http.js';

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn().mockResolvedValue(undefined) }));
const composition = createFirstPartySourceComposition();
const offline = offlineSources(composition);

it('核实的 Moka 空站和混合站首屏缺少实习职位均不降低门户健康状态', async () => {
  const key = 'gigadevice.intern';
  const { adapter } = composition.registry.resolve(key, {});
  const context = offline.context(key);
  const social = parseMokaJob(
    {
      ...mokaSemiconductorFixture,
      title: '设备研发工程师',
      orgId: 'gigadevice',
      commitment: '全职',
      hireMode: 1,
      projectFolder: null,
    },
    key,
  );
  const empty = samplePage(() => []);
  expect((await adapter.healthCheck({ ...context, page: empty })).status).toBe('healthy');
  const mixed = samplePage(() => [social]);
  expect((await adapter.healthCheck({ ...context, page: mixed })).status).toBe('healthy');
  expect((await offline.discover(key, { ...context, page: mixed })).jobs).toEqual([]);
  const malformed = samplePage(() => [{ id: 'unknown' }]);
  expect((await adapter.healthCheck({ ...context, page: malformed })).status).toBe('unhealthy');
});

describe('银行官网发布单位、项目和报名时效', () => {
  const bankRow = {
    publishGID: '70000000-0000-4000-8000-000000000001',
    jobDisplay: '宏观研究岗',
    branchCodeName: '总行招商银行研究院',
  };

  it('招行社招允许总行部门省略前缀，拒绝其他单位及编号的详情', async () => {
    const key = 'cmbchina.social';
    const read = (detail: Partial<typeof bankRow>): ReturnType<typeof offline.normalized> =>
      offline.normalized(
        key,
        offline.context(key, (request) => ({
          returnCode: 'SUC0000',
          body: request.url.endsWith('/getList')
            ? { data: [bankRow], total: 1 }
            : {
                ...bankRow,
                ...detail,
                jobResponsibility: '<p>分析经济数据</p>',
                jobRequirement: '熟悉统计方法',
                locationName: '深圳市、北京市',
              },
        })),
      );
    expect(await read({ branchCodeName: '招商银行研究院' })).toMatchObject([
      {
        externalJobId: bankRow.publishGID,
        department: '总行招商银行研究院',
        locations: ['北京市', '深圳市'],
        description: '分析经济数据\n\n熟悉统计方法',
        detailUrl:
          'https://career.cmbchina.com/positionDetail/social?publishId=' + bankRow.publishGID,
      },
    ]);
    await expect(read({ branchCodeName: '采购管理部' })).rejects.toMatchObject({
      category: 'parse_changed',
    });
    await expect(read({ publishGID: '70000000-0000-4000-8000-000000000002' })).rejects.toThrow();
  });

  it('招行实习使用实习项目，校招项目的详情不可混入，有效空集与业务失败分开处理', async () => {
    const key = 'cmbchina.intern';
    const ctx = offline.context(key, (request) => {
      if (request.url.endsWith('/getList')) {
        expect(JSON.parse(String(request.body))).toMatchObject({
          recruitmentTypeId: 'DF94FD6D-26D3-4A19-9E69-577C4BA1DE82',
          pageSize: 100,
          locationIdList: [],
        });
        return { returnCode: 'SUC0000', body: { total: 1, data: [bankRow] } };
      }
      return {
        returnCode: 'SUC0000',
        body: {
          ...bankRow,
          locationName: '深圳市',
          recruitmentTypeID: '96574F8D-C7ED-4772-AE7C-BAC896D190C1',
          jobRequirement: '合成正文',
        },
      };
    });
    await expect(offline.normalized(key, ctx)).rejects.toMatchObject({ category: 'parse_changed' });
    const empty = (returnCode: string): ReturnType<typeof offline.discover> =>
      offline.discover(
        key,
        offline.context(key, () => ({ returnCode, body: { total: 0, data: [] } })),
      );
    expect((await empty('SUC0000')).jobs).toEqual([]);
    await expect(empty('ERROR')).rejects.toThrow();
  });

  const post = {
    postId: '00000000000000000001',
    recruitType: 'R00302',
    recruitTypeStr: '社会招聘',
    publishPostName: '软件研发工程师',
    belongsStruName: '数据中心',
    enterEndTime: '2027-01-12 23:59:59',
  };
  const response = { retCode: '0', data: { page: 1, pageSize: 100, total: 1, dataList: [post] } };

  const request: SourcePageCollectionRequest = {
    sourceKey: 'icbc.social',
    requestId: 'fixture',
    url: 'https://job.icbc.com.cn/pc/index.html#/main/social/home/post',
    allowedHosts: ['job.icbc.com.cn'],
    signal: new AbortController().signal,
    timeoutMs: 1000,
    maximumPages: 3,
    maximumResponseBytes: 1024 * 1024,
    pageSize: 100,
    listEndpointPath: '/icbc/trmo/post/qryPostList',
    responseShape: 'icbc-jobs',
  };
  const browser = (evaluate: ReturnType<typeof vi.fn>): Page =>
    ({
      goto: vi.fn().mockResolvedValue({ status: () => 200, headers: () => ({}) }),
      evaluate,
      url: () => request.url,
      close: vi.fn().mockResolvedValue(undefined),
      isClosed: () => false,
    }) as unknown as Page;

  it('工行首 100 条过期仍继续翻页，两个相同的有效职位只请求一次详情', async () => {
    const expired = Array.from({ length: 100 }, (_, i) => ({
      ...post,
      postId: String(i + 100).padStart(20, '0'),
      enterEndTime: '2020-01-01 00:00:00',
    }));
    const active = { ...post, enterEndTime: '2099-12-31 23:59:59' };
    const replies = [
      { ...response.data, total: 102, dataList: expired },
      { ...response.data, total: 102, page: 2, dataList: [active, active] },
      {
        ...active,
        placeStr: '上海市',
        postDepict: Buffer.from(encodeURIComponent('<p>开发系统</p>')).toString('base64'),
      },
    ];
    const evaluate = vi.fn().mockImplementation(() =>
      Promise.resolve({
        status: 200,
        text: JSON.stringify({ retCode: '0', data: replies.shift() }),
      }),
    );
    const result = await collectIcbcJobs(browser(evaluate), request, {});
    expect(result.coverage).toBe('complete');
    expect(result.pages.map((p) => p.records.length)).toEqual([100, 2]);
    expect(result.pages[1]?.records[0]).toMatchObject({ id: post.postId, description: '开发系统' });
    expect(evaluate).toHaveBeenCalledTimes(3);
    expect(evaluate.mock.calls[2]?.[1]).toMatchObject({
      path: '/icbc/trmo/post/qryPostById',
      params: { postId: post.postId },
    });
  });

  it.each([
    ['2026-11-19 10:19:05', '2026-11-20 01:02:03', Date.parse('2026-11-19T17:02:03Z')],
    ['2026-11-19 10:19:05', undefined, Date.parse('2026-11-19T02:19:05Z')],
    ['2026-02-30 11:00:00', null, null],
    [undefined, undefined, null],
  ])('工行只取列表 %s 或详情 %s 的发布时间', async (list, detail, expected) => {
    const { dataList } = parseIcbcList(
      { ...response, data: { ...response.data, dataList: [{ ...post, publishTime: list }] } },
      sections.social,
      1,
      100,
    );
    const job = {
      ...post,
      publishTime: detail,
      enterBeginTime: '2026-11-19 00:00:00',
      lstModiTime: '2026-12-01 00:00:00',
      placeStr: '中国-上海市',
      postDepict: Buffer.from(encodeURIComponent('<p>维护支付系统</p>')).toString('base64'),
    };
    const row = dataList[0];
    if (!row) throw new Error('工行列表缺少样本');
    const page = samplePage(() => [parseIcbcDetail({ retCode: '0', data: job }, row)]);
    const key = 'icbc.social';
    expect(await offline.normalized(key, { ...offline.context(key), page })).toMatchObject([
      { publishedAt: expected },
    ]);
  });

  it('工行限流停止且保留官方等待要求，网络异常保持可重试', async () => {
    const retryAfter = 'Mon, 01 Jun 2026 12:00:00 GMT';
    const limited = browser(vi.fn().mockResolvedValue({ status: 429, retryAfter }));
    await expect(collectIcbcJobs(limited, request, {})).rejects.toMatchObject({
      category: 'rate_limited',
      retryAfterAt: Date.parse('2026-06-01T12:00:00Z'),
    });
    const failed = browser(vi.fn().mockRejectedValue(new Error('Failed to fetch')));
    await expect(collectIcbcJobs(failed, request, {})).rejects.toMatchObject({
      category: 'temporary',
    });
  });

  it('工行核对原始页、招聘项目、北京时间及带前导零的完整编号', () => {
    const parsed = parseIcbcList(response, sections.social, 1, 100);
    const row = parsed.dataList[0];
    if (!row) throw new Error('工行列表缺少样本');
    expect(row.enterEndTime).toBe(Date.parse('2027-01-12T15:59:59Z'));
    expect(() => parseIcbcList(response, sections.campus, 1, 100)).toThrow();
    expect(() => parseIcbcList(response, sections.social, 2, 100)).toThrow();
    const detail = {
      ...post,
      placeStr: '中国-上海市',
      postDepict: Buffer.from(encodeURIComponent('<p>维护支付系统</p>')).toString('base64'),
    };
    expect(parseIcbcDetail({ retCode: '0', data: detail }, row)).toMatchObject({
      id: post.postId,
      description: '维护支付系统',
      workLocations: ['上海市'],
    });
    const read = (patch: object): unknown =>
      parseIcbcDetail({ retCode: '0', data: { ...detail, ...patch } }, row);
    expect(() => read({ postId: '00000000000000000002' })).toThrow();
    expect(() => read({ postDepict: 'JQ==' })).toThrow();
  });

  it('工行跳过已截止的摘要，整页只有过期职位时不推断其他职位下架', async () => {
    const key = 'icbc.campus';
    const page = samplePage(() => [{ id: post.postId, expired: true }]);
    const { complete, jobs } = await offline.discover(key, { ...offline.context(key), page });
    expect(jobs).toEqual([]);
    expect(complete).toMatchObject({
      coverage: 'complete',
      diagnostics: { absenceReliable: false },
    });
  });
});

describe('蚂蚁集团的混合招聘项目', () => {
  it('按官网批次而非计划名称分流，未核实的批次停止处理', async () => {
    const raw = {
      name: '交易系统研发工程师',
      description: '研发支付系统',
      workLocations: ['杭州'],
      batchType: 'graduate',
      batchTypeDesc: '应届生',
      batchName: '2027届蚂蚁星- Plan A人才计划',
    };
    const research = {
      ...raw,
      batchType: 'talent_plan',
      batchTypeDesc: '人才计划',
      batchName: '研究型实习生',
    };
    const items = [
      raw,
      research,
      { ...research, batchName: '蚂蚁集团新加坡实习生招聘' },
      { ...raw, batchType: 'trainee', batchTypeDesc: '实习生', batchName: '日常实习' },
    ];
    const page = samplePage(() => items.map((item, i) => ({ ...item, id: String(i + 1) })));
    const ids = async (key: string): Promise<string[]> =>
      (await offline.normalized(key, { ...offline.context(key), page }, false)).map(
        (job) => job.externalJobId,
      );
    expect(await ids('antgroup.intern')).toEqual(['2', '3', '4']);
    expect(await ids('antgroup.campus')).toEqual(['1']);
    expect(() => antChannel({ ...research, batchName: '专项计划' })).toThrow();
    await expect(ids('antgroup.social')).rejects.toThrow();
  });

  it('蚂蚁社招重复编号只入库一次，本轮仍完整结束且不得推断缺失', async () => {
    const key = 'antgroup.social';
    const page = samplePage(() =>
      ['10', '11', '11', '12'].map((id) => ({
        id,
        name: '支付平台工程师',
        description: '开发支付平台',
        batchType: null,
        batchName: null,
        batchTypeDesc: null,
        workLocations: ['上海'],
      })),
    );
    const { jobs, complete } = await offline.discover(key, { ...offline.context(key), page });
    expect(jobs.map((job) => job.externalJobId)).toEqual(['10', '11', '12']);
    expect(complete).toMatchObject({
      coverage: 'complete',
      discoveredCount: 3,
      diagnostics: { duplicateIds: 1, absenceReliable: false },
    });
  });

  it('翻页核对响应页码并剔除追踪字段，避免把非成功信封当成空列表', () => {
    const body = {
      success: true,
      errorCode: 'success',
      currentPage: 2,
      pageSize: 20,
      totalCount: 21,
      content: [
        {
          id: 123,
          name: '支付系统开发',
          batchType: null,
          batchName: null,
          batchTypeDesc: null,
          tid: 'tracking',
          description: '开发支付平台',
          requirement: null,
          department: null,
          workLocations: ['杭州'],
          publishTime: null,
        },
      ],
    };
    const parse = (patch: object): { items: unknown } =>
      antBrowserJson.parse({ ...body, ...patch }, { currentPage: 2, limit: 20 }, 20);
    expect(parse({}).items).toMatchObject([{ id: 123 }]);
    expect(parse({}).items).not.toEqual([expect.objectContaining({ tid: 'tracking' })]);
    expect(() => parse({ currentPage: 1 })).toThrow();
    expect(() => parse({ success: false, content: [] })).toThrow();
  });
});

describe('集团专题与独立招聘单位', () => {
  const entry = (org: string, id: number): { company: object; job: object } => ({
    company: { companyId: 105347, campusOrgName: org, slaveDisplayOrgName: '中国联通' },
    job: {
      id,
      title: '网络研发工程师',
      url: 'https://xiaoyuan.zhaopin.com/job/CC123J' + String(id),
      jobNumber: 'CC123J' + String(id),
      detail: '<p>通信网络研发</p>',
      cityName: '深圳',
      minEducationName: '本科',
      positionSourceType: 2,
      employmentType: 5,
    },
  });
  const list = (
    jobList: unknown[],
  ): {
    code: number;
    message: string;
    data: { jobList: unknown[]; pageInfo: Record<string, number> };
  } => ({
    code: 200,
    message: 'success',
    data: { jobList, pageInfo: { pageSize: 2, pageIndex: 1, totalNum: 9 } },
  });

  it('整页排除联通数科仍继续翻页，官网总数不一致保留有效职位和下架保护', async () => {
    const key = 'unicom.campus';
    const ctx = offline.context(
      key,
      (request) => {
        const params = JSON.parse(String(request.body)) as { pageIndex: number };
        expect(params).toMatchObject({ orgNumbers: ['105347'], workRegionIds: '', jobTypes: '' });
        if (params.pageIndex === 1)
          return list([entry('联通数字科技有限公司', 1), entry('联通数科', 2)]);
        const next = list([entry('中国联通广东省分公司', 3)]);
        next.data.pageInfo.pageIndex = 2;
        return next;
      },
      { pageSize: 2 },
    );
    const { complete, jobs } = await offline.discover(key, ctx);
    expect(jobs.map((row) => row.externalJobId)).toEqual(['CC123J3']);
    expect(complete).toMatchObject({
      pages: 2,
      coverage: 'complete',
      diagnostics: { absenceReliable: false },
    });
  });

  it.each([
    ['https://campus1.zhaopin.com/Resume/CheckIntoApp?pid=CC123J7', true],
    ['https://campus1.zhaopin.com/Resume/CheckIntoApp?pid=CC123J8', false],
    ['https://campus1.zhaopin.com/Resume/CheckIntoApp?pid=CC123J7&redirect=abc', false],
    ['https://invalid.example/Resume/CheckIntoApp?pid=CC123J7', false],
    [null, false],
  ] as const)('联通只使用指向本职位的官方投递地址 %s', async (deliveryPath, valid) => {
    const key = 'unicom.campus';
    const row = entry('中国联通广东省分公司', 7);
    const job = { ...row.job, deliveryPath, modifiedTime: 1789130256119 };
    const ctx = offline.context(key, () => list([{ ...row, job }]), { pageSize: 2 });
    const detailUrl = 'https://xiaoyuan.zhaopin.com/job/CC123J7';
    expect(await offline.normalized(key, ctx)).toMatchObject([
      { detailUrl, applyUrl: valid ? deliveryPath : detailUrl, publishedAt: null },
    ]);
  });

  it('链接与编号不一致或不属于中国联通的职位不能入库', () => {
    const row = entry('中国联通广东省分公司', 7);
    expect(() => parseUnicomPage(list([{ ...row, job: { ...row.job, id: 9 } }]))).toThrow();
    expect(() =>
      parseUnicomPage(list([{ ...row, company: { ...row.company, companyId: 123 } }])),
    ).toThrow();
  });
});
