import { collectDiscovery, type SourceHttpClient } from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it } from 'vitest';
import {
  baiduConfigSchema,
  baiduListResponseSchema,
  createBaiduAdapter,
  type BaiduRecruitType,
} from '../../src/sources/index.js';
import {
  checkSource,
  createContext,
  expectAccessBlocked,
  sampleClient,
  readSample,
} from './offline-http.js';

const config = baiduConfigSchema.parse({ pageSize: 1 });

const intern = await readSample('baidu/intern-page.json');
const graduate = await readSample('baidu/graduate-page.json');
const internJobs = baiduListResponseSchema.parse(intern).data.list;
const graduateJobs = baiduListResponseSchema.parse(graduate).data.list;

function fixtureHttp(
  options: { readonly duplicateIntern?: boolean; requests?: URLSearchParams[] } = {},
): SourceHttpClient {
  return sampleClient((request) => {
    const body = new URLSearchParams(request.body ?? '');
    expect(request.headers?.['content-type']).toContain('application/x-www-form-urlencoded');
    options.requests?.push(body);
    const recruitType = body.get('recruitType') as BaiduRecruitType;
    const pageSize = Number(body.get('pageSize'));
    const page = Number(body.get('curPage'));
    const source = recruitType === 'INTERN' ? internJobs : graduateJobs;
    const start = (page - 1) * pageSize;
    const list = source.slice(start, start + pageSize);
    if (options.duplicateIntern && recruitType === 'INTERN' && page === 2) {
      const duplicate = internJobs[0];
      if (!duplicate) throw new Error('Intern fixture is empty');
      list.splice(0, list.length, duplicate);
    }
    return {
      status: 'ok',
      message: 'success',
      data: { pageNum: page, pageSize, total: String(source.length), list },
    };
  });
}

const context = createContext('baidu.campus', config, fixtureHttp);

describe('Baidu campus source adapter', () => {
  const adapter = createBaiduAdapter();

  it('uses the verified form protocol and collects internships before graduate jobs', async () => {
    const requests: URLSearchParams[] = [];

    const http = fixtureHttp({ requests });
    const discovery = await collectDiscovery(adapter.discover(context(http)));
    expect(discovery.completion).toMatchObject({
      coverage: 'complete',
      pages: 5,
      discoveredCount: 3,
    });
    expect(requests.map((body) => [body.get('recruitType'), body.get('curPage')])).toEqual([
      ['INTERN', '1'],
      ['INTERN', '2'],
      ['INTERN', '3'],
      ['GRADUATE', '1'],
      ['GRADUATE', '2'],
    ]);
  });

  it('实习职位先于校招全职，校验内联正文和详情地址', async () => {
    const { job } = await checkSource(
      createBaiduAdapter,
      context(),
      [
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        '33333333-3333-4333-8333-333333333333',
      ],
      { intern, graduate },
    );
    expect(job).toMatchObject({
      title: 'AI产品实习生（J100001）',
      department: '移动生态事业群',
      jobFamily: '产品',
      locations: ['北京市', '上海市'],
      employmentType: '实习',
      educationText: '本科',
    });
    expect(job.description).toContain('岗位职责');
    expect(job.description).toContain('任职要求');
    expect(job.detailUrl).toContain('/jobs/detail/INTERN/');
  });

  it('连续相同满页判定停滞，仍读取其他分区', async () => {
    const discovery = await collectDiscovery(
      adapter.discover(context(fixtureHttp({ duplicateIntern: true }))),
    );
    expect(discovery.completion).toMatchObject({
      coverage: 'partial',
      discoveredCount: 2,
      diagnostics: { reason: 'pagination_not_advanced', duplicateIds: 1, absenceReliable: false },
    });
  });

  it('preserves access-blocked failures and health diagnostics', () =>
    expectAccessBlocked(adapter, context));
});
