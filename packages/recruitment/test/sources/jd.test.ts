import { collectDiscovery, type SourceHttpClient } from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it } from 'vitest';
import {
  createJdAdapter,
  createJdInternAdapter,
  jdCampusConfigSchema,
  type JdCampusListResponse,
  jdConfigSchema,
} from '../../src/sources/index.js';
import {
  readDiscovery,
  checkSource,
  createContext,
  expectAccessBlocked,
  sampleClient,
  readSample,
} from './offline-http.js';

const config = jdConfigSchema.parse({ pageSize: 2 });
const [listPage1, listPage2] = await Promise.all([
  readSample('jd/list-page-1.json'),
  readSample('jd/list-page-2.json'),
]);

function fixtureHttp(overrides: { readonly secondPage?: unknown } = {}): SourceHttpClient {
  return sampleClient((request) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/job_count')) return '3';
    if (url.pathname.endsWith('/job_list')) {
      const body = new URLSearchParams(request.body ?? '');
      const page = body.get('pageIndex');
      const pageBody = page === '1' ? listPage1 : (overrides.secondPage ?? listPage2);
      return JSON.stringify(pageBody);
    }
    throw new Error(`Unexpected fixture request: ${url.pathname}`);
  }, 'text/plain');
}

const context = createContext('jd.social', config, fixtureHttp);

describe('JD source adapter contract', () => {
  const adapter = createJdAdapter();
  it('京东社招契约和官网稳定链接', async () => {
    const { job } = await checkSource(createJdAdapter, context(), ['221794', '223015', '222845'], {
      listPage1,
      listPage2,
    });
    expect(job).toMatchObject({
      externalJobId: '221794',
      title: '渠道销售岗',
      department: '京东零售',
      locations: ['北京市'],
      publishedAt: 1787155200000,
    });
    expect(job.description).toContain('岗位职责');
    expect(job.detailUrl).toBe('https://zhaopin.jd.com/web/job/job_info_list/3');
    expect(job.applyUrl).toBe('https://zhaopin.jd.com/web/job/job_info_list/3');
  });

  it('accepts the actual empty page before the reference total', async () => {
    const emptySecond: unknown[] = [];
    const discovery = await collectDiscovery(
      adapter.discover(context(fixtureHttp({ secondPage: emptySecond }))),
    );
    expect(discovery.completion).toMatchObject({
      coverage: 'complete',
      discoveredCount: 2,
      diagnostics: { absenceReliable: false },
    });
  });

  it('preserves access-blocked classification and health diagnostics', () =>
    expectAccessBlocked(adapter, context));
});

const fixture = (await readSample('jd-campus/page-1.json')) as JdCampusListResponse;
describe('JD campus source adapter', () => {
  const config = jdCampusConfigSchema.parse({ pageSize: 10 });
  const context = createContext('jd.intern', config, () => sampleClient(() => fixture));

  const adapter = createJdInternAdapter();

  it('京东实习按 publishId 采集职位，规范化职责和地点', async () => {
    const ctx = context();
    const { jobs, complete } = await readDiscovery(adapter, ctx);
    expect(complete).toMatchObject({ coverage: 'complete', discoveredCount: 2, pages: 1 });
    const discovered = jobs[0];
    if (!discovered) throw new Error('缺少京东职位样本');
    const normalized = await adapter.normalize({ discovered, detail: null }, ctx);
    expect(normalized.job).toMatchObject({
      externalJobId: '4864',
      title: '物流运营',
      employmentType: '实习',
      locations: ['北京市-北京市', '广东省-广州市'],
      detailUrl: 'https://campus.jd.com/#/details?id=4864&type=present',
      applyUrl: 'https://campus.jd.com/#/details?id=4864&type=present',
    });
    expect(normalized.job.description).toContain('岗位职责');
  });

  it('重复 publishId 去重并禁用下架', async () => {
    const duplicateFixture = {
      ...fixture,
      body: {
        ...fixture.body,
        totalNumber: 2,
        items: [fixture.body.items[0], fixture.body.items[0]],
      },
    };
    const duplicateHttp = sampleClient(() => duplicateFixture);
    const discovery = await collectDiscovery(adapter.discover(context(duplicateHttp)));
    expect(discovery.completion).toMatchObject({
      coverage: 'complete',
      discoveredCount: 1,
      diagnostics: { duplicateIds: 1, absenceReliable: false },
    });
  });

  it('classifies access-blocked responses without masking them', () =>
    expectAccessBlocked(adapter, context));
});
