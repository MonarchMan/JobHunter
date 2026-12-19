import { parseId } from '@jobhunter/common/domain';
import type { NormalizedJob } from '@jobhunter/recruitment/domain';
import type {
  DiscoverContext,
  SourceHttpRequest,
  SourceHttpResponse,
  SourcePageCollectionPage,
  SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it } from 'vitest';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { parseMokaJob } from '../../src/sources/shared/moka/protocol.js';
import { mokaSemiconductorFixture as moka } from '../fixtures/semiconductor.js';
import { manufacturingFixtures as f } from '../fixtures/smart-manufacturing.js';

const { registry } = createFirstPartySourceComposition();

/** 从真实注册表装配适配器；只替换匿名浏览器与 HTTP 端口，验证发现、详情和规范化。 */
async function read(
  key: string,
  input: {
    browser?: (request: SourcePageCollectionRequest) => SourcePageCollectionPage['records'];
    http?: (request: SourceHttpRequest) => unknown;
    categoryIds?: string[];
  },
): Promise<NormalizedJob[]> {
  const { adapter, config } = registry.resolve(key, {});
  const context: DiscoverContext<unknown> = {
    companyId: parseId('018f0000-0000-7000-8000-000000000828', 'Company'),
    sourceId: parseId('018f0000-0000-7000-8000-000000008282', 'JobSource'),
    config,
    ...(input.categoryIds ? { categoryIds: input.categoryIds } : {}),
    requestId: 'industrial-sample',
    signal: new AbortController().signal,
    timeoutMs: 1000,
    cursor: null,
    http: {
      request<T>(request: SourceHttpRequest): Promise<SourceHttpResponse<T>> {
        if (!input.http) throw new Error('意外 HTTP 请求');
        expect(request.sourceKey).toBe(key);
        return Promise.resolve({
          status: 200,
          headers: new Headers(),
          url: request.url,
          body: input.http(request) as T,
        });
      },
    },
    page: {
      snapshot: () => Promise.reject(new Error('意外网页快照')),
      collect(request) {
        if (!input.browser) throw new Error('意外浏览器请求');
        const records = input.browser(request);
        return Promise.resolve({
          coverage: 'complete',
          pages: [{ page: 1, url: request.url, records, total: records.length, capturedAt: 1 }],
        });
      },
    },
  };
  const jobs: NormalizedJob[] = [];
  let complete = false;
  for await (const event of adapter.discover(context)) {
    if (event.type === 'complete') {
      expect(event).toMatchObject({ coverage: 'complete', discoveredCount: jobs.length });
      complete = true;
    }
    if (event.type !== 'job') continue;
    const discovered = event.job;
    const detail = adapter.fetchDetail ? await adapter.fetchDetail(discovered, context) : null;
    jobs.push((await adapter.normalize({ discovered, detail }, context)).job);
  }
  expect(complete).toBe(true);
  return jobs;
}

describe('汽车和工业装备官网契约（AME-002、AME-004）', () => {
  it.each([
    ['zeron.intern', 'campus', '202'],
    ['zeron.intern.social', 'social', '301'],
    ['zeron.campus', 'campus', '201'],
    ['zeron.social', 'social', '101'],
  ] as const)('%s 无职类仍按两个门户的招聘性质分流', async (key, site, type) => {
    const entry = `https://zeron.jobs.feishu.cn/${site}/position`;
    const jobs = await read(key, {
      browser(request) {
        expect(request.url).toBe(`${entry}/list`);
        const social = site === 'social';
        const parent = social ? { id: '1', name: '社招' } : { id: '2', name: '校招' };
        return [
          { id: social ? '301' : '202', name: '实习', parent },
          { id: social ? '101' : '201', name: '全职', parent },
        ].map((nature) => ({
          ...f.insta360,
          id: '880' + nature.id,
          detailUrl: `${entry}/880${nature.id}/detail`,
          recruit_type: nature,
        }));
      },
    });
    expect(jobs.map((job) => job.detailUrl)).toEqual([`${entry}/880${type}/detail`]);
  });

  it.each([
    ['hirain.intern', 'campus', ['168293'], 'internship'],
    ['hirain.campus', 'campus', ['168294', '170270'], 'campus'],
    ['hirain.social', 'social', ['171979', '168299', '170245'], 'social'],
  ] as const)('%s 各分区共享限频，去重并保留独有职位的详情站点', async (key, site, ids, type) => {
    const entry = `https://app.mokahr.com/${site}-recruitment/jingweihengrun/`;
    let count = 0;
    const jobs = await read(key, {
      browser(request) {
        const index = count++;
        expect(request.rateLimitKey ?? request.sourceKey).toBe(key);
        expect(request.url).toBe(`${entry}${String(ids[index])}#/jobs`);
        const row = {
          ...moka,
          orgId: 'jingweihengrun',
          projectFolder: null,
          hireMode: site === 'social' ? 1 : 2,
          commitment: type === 'internship' ? '实习' : '全职',
        };
        const shared = parseMokaJob(row, key);
        const other = parseMokaJob(
          { ...row, id: f.id, commitment: type === 'internship' ? '兼职' : '实习' },
          key,
        );
        if (index === 0) return [shared, other];
        const id = f.id.slice(0, -1) + String(index + 1);
        return [shared, other, parseMokaJob({ ...row, id }, key)];
      },
    });
    expect(jobs.map((job) => job.recruitmentCategory)).toEqual(ids.map(() => type));
    expect(jobs.map((job) => job.detailUrl)).toEqual(
      ids.map(
        (id, index) =>
          `${entry}${id}#/job/${index ? f.id.slice(0, -1) + String(index + 1) : moka.id}`,
      ),
    );
  });

  it('节卡校招只查中文已发布岗位，同名同链接按官网编号区分', async () => {
    const jobs = await read('jaka.campus', {
      http(request) {
        expect(request.url).toBe('https://www.jaka.com/prod-api/api/recruit/position/list');
        expect(request.headers).toMatchObject({ languagesCode: 'zh' });
        expect(JSON.parse(request.body ?? '{}')).toEqual({ status: 2, recruitType: 1 });
        return {
          code: 200,
          data: [10, 11].map((id) => ({
            id,
            status: '2',
            languagesCode: 'zh',
            recruitType: 1,
            positionName: '合成硬件工程师',
            positionDesc: '<p>硬件调试</p>',
            deliverQualification: '<p>具备电路设计经验</p>',
            workAddress: '上海市闵行区',
          })),
        };
      },
    });
    expect(jobs.map((job) => job.externalJobId)).toEqual(['10', '11']);
    expect(jobs[0]).toMatchObject({
      detailUrl: 'https://www.jaka.com/zh/position/',
      locations: ['上海市闵行区'],
    });
    expect(jobs[0]?.description).toContain('具备电路设计经验');
  });

  it('节卡北森仅查社招，按本门户职类字典筛选研发', async () => {
    const jobs = await read('jaka.social', {
      categoryIds: ['研发'],
      http(request) {
        const body: unknown = JSON.parse(request.body ?? '{}');
        expect(body).toMatchObject({
          Category: ['1'],
          PortalId: '5de1c896-5eed-4345-b6fa-4b9c32048aba',
        });
        if (request.url.endsWith('/GetJobAdSearchConditions'))
          return {
            Code: 200,
            Data: [
              { Name: '职位类型', Value: 'ClassificationOne', Data: [{ Value: 5, Text: '研发' }] },
            ],
          };
        expect(body).toMatchObject({ ClassificationOne: [5] });
        return { Code: 200, Count: 1, Data: [{ ...f.beisen, CategoryId: '1' }] };
      },
    });
    expect(jobs[0]?.detailUrl).toBe(`https://jaka.zhiye.com/social/detail?jobAdId=${f.id}`);
  });

  it('奥普特同站岗位读取职责与要求，排除占位外链和通用福利', async () => {
    const jobs = await read('opt.social', {
      http(request) {
        if (request.url === 'https://www.optmv.com/join/society.html')
          return `<div class="job-list">
            <a href="https://www.baidu.com/" class="job-item">运控销售经理 社会招聘</a>
            <a href="/content/details217_987.html" class="job-item">社会招聘 合成工程师</a>
          </div>`;
        expect(request.url).toBe('https://www.optmv.com/content/details217_987.html');
        return `<h1 class="job-title"><span>合成工程师</span><span>长招</span></h1>
          <div class="job-meta-row">工作地点：东莞/苏州
          学历要求：本科</div>
          <div class="job-section"><h3>岗位职责</h3><p>视觉研发</p></div>
          <div class="job-section"><h3>任职要求</h3><p>熟悉光学</p></div>
          <div class="job-section"><h3>我们提供</h3><p>福利</p></div>`;
      },
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: '合成工程师',
      externalJobId: '987',
      locations: ['东莞', '苏州'],
    });
    expect(jobs[0]?.description).toContain('熟悉光学');
    expect(jobs[0]?.description).not.toContain('福利');
  });

  it('奥普特未知外链不能当成有效空列表', async () => {
    await expect(
      read('opt.social', {
        http: () =>
          '<div class="job-list"><a class="job-item" href="https://example.org/">社会招聘</a></div>',
      }),
    ).rejects.toMatchObject({ category: 'parse_changed' });
  });

  it.each([
    ['opt.campus', 1, 'campus'],
    ['opt.social.dayee', 2, 'society'],
  ] as const)('%s 使用大易对应招聘类型并保留职类请求', async (key, type, postType) => {
    const jobs = await read(key, {
      categoryIds: ['0/1227/109903'],
      http(request) {
        const row = {
          postName: '合成工程师',
          postId: 'ab12',
          company: '广东奥普特科技股份有限公司',
          recruitType: type,
          postType: '0/1227/109903',
          workContent: '研发成像系统',
        };
        const envelope = { state: '200', type: 'success' };
        if (request.url.includes('/listPositionDetail/')) return { ...envelope, data: row };
        expect(Object.fromEntries(new URLSearchParams(request.body))).toMatchObject({
          recruitType: String(type),
          postTypeCode: '0/1227/109903',
        });
        const pageForm = { pageData: [row], currentPage: 1, pageSize: 12, dataCount: 1 };
        return { ...envelope, data: { pageForm } };
      },
    });
    expect(jobs[0]?.detailUrl).toBe(
      `https://opt.hotjob.cn/SU6a8562191ad6db7cf8087df0/pb/posDetail.html?postId=ab12&postType=${postType}`,
    );
  });
});
