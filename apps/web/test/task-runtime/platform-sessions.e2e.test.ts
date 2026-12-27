import { platformFixture } from '../fixtures/platform.js';
import { expect, it, vi, afterEach } from 'vitest';
import {
  ZhilianCdpSessionProvider,
  Job51CdpSessionProvider,
  Job51HttpSession,
  ZhilianCampusHttpSession,
  ZhilianSearchHttpSession,
  ZhilianCampusSelectionSession,
  LiepinRecommendationHttpSession,
  LiepinCdpSessionProvider,
  type ZhilianSearchTemplates,
} from '@jobhunter/recruitment/platform-connectors';
import { parseId } from '@jobhunter/common/domain';
import { webJobQuerySchema } from '@jobhunter/matching/contracts/web';

afterEach(() => vi.restoreAllMocks());

/** 只替换浏览器取证及上游响应，Web 发布命令，生产任务引擎消费并写入隔离库。 */
async function verifySession(
  provider: 'zhilian' | '51job' | 'liepin',
  expected: { externalId?: string; description?: string; repeat?: boolean },
): Promise<void> {
  const { db, services, web, run, jobs, checkIsolation } = await platformFixture(provider);
  const beforeBoss = services.boss.snapshot();
  const { generation } = await run({
    action: 'connect',
    portFile: '/fixture/DevToolsActivePort',
    targetId: 'fixture',
    ...(provider === 'zhilian' ? {} : { acquisitionMode: 'http' }),
  });
  expect((await run({ action: 'next', generation })).savedCount).toBe(1);
  expect(web.snapshot().batch).toMatchObject({ savedCount: 1 });
  expect(web.snapshot().batch).not.toHaveProperty('candidates');
  const query = services.webJobs.list(
    webJobQuerySchema.parse({ sourceKind: 'platform', providerKey: provider }),
  );
  expect(query.page.total).toBe(1);
  const id = query.items[0]?.id;
  if (!id) throw new Error('Missing saved platform job');
  if (expected.externalId) {
    expect(db.client.prepare('SELECT external_job_id FROM jobs WHERE id=?').pluck().get(id)).toBe(
      expected.externalId,
    );
    if (expected.repeat) {
      const command = {
        action: 'detail',
        generation,
        externalJobId: expected.externalId,
      } as const;
      for (let i = 0; i < 2; i++) expect((await run(command)).jobId).toBe(id);
    }
  }
  const description = jobs.get(parseId(id, 'Job'))?.description;
  if (expected.description) expect(description).toBe(expected.description);
  else expect(description).toBeTruthy();
  expect(services.webJobs.list(webJobQuerySchema.parse({})).page.total).toBe(0);
  expect(
    services.webJobs.list(webJobQuerySchema.parse({ sourceKind: 'platform', providerKey: 'boss' }))
      .page.total,
  ).toBe(0);
  await run({ action: 'disconnect', generation });
  expect(web.snapshot().connection?.status).toBe('disconnected');
  expect(services.boss.snapshot()).toEqual(beforeBoss);
  checkIsolation();
  for (const table of ['jobs', 'tasks', 'job_observations', 'platform_connections']) {
    const rows = db.client.prepare(`SELECT * FROM ${table}`).all();
    expect(JSON.stringify(rows)).not.toMatch(
      /fixture-(?:secret|at|rt|resume|cookie)|private-liepin-fixture|test-(?:at|rt|resume)/,
    );
  }
}
const searchFixture: {
  readonly templates: ZhilianSearchTemplates;
  readonly row: unknown;
  readonly detail: unknown;
} = {
  templates: {
    list: {
      url: 'https://fe-api.zhaopin.com/c/i/search/positions?at=test-at&rt=test-rt&platform=13&version=0.0.0',
      headers: { 'x-zp-platform': '13', 'x-zp-business-system': '1' },
      body: JSON.stringify({
        S_SOU_FULL_INDEX: '示例岗位',
        S_SOU_WORK_CITY: '101',
        S_SOU_WORK_EXPERIENCE: '0305',
        order: 0,
        actionid: 'test-action',
        pageSize: 20,
        pageIndex: 1,
        cvNumber: 'test-resume',
        at: 'test-at',
        rt: 'test-rt',
        eventScenario: 'pcSearchedSouSearch',
        anonymous: 0,
        resumeNumber: 'test-resume',
        clickFilterBlackCompany: false,
        platform: 13,
        version: '0.0.0',
        sortType: 'DEFAULT',
      }),
    },
    detail: {
      url: 'https://fe-api.zhaopin.com/c/i/jobs/position-detailv3?number=TEST_JOB&at=test-at&rt=test-rt&cvNumber=test-resume&resumeNumber=test-resume&identity=1&platform=13&version=0.0.0',
      headers: { 'x-zp-platform': '13', 'x-zp-business-system': '1' },
    },
  },
  row: {
    number: 'TEST_JOB',
    name: '示例工程师',
    companyNumber: 'TEST_COMPANY',
    companyName: '示例公司',
    workCity: '上海',
    salary60: '面议',
    education: '本科',
    workingExp: '3-5年',
  },
  detail: {
    code: 200,
    apiCode: 200,
    data: {
      detailedPosition: {
        positionNumber: 'TEST_JOB',
        positionName: '示例工程师',
        positionWorkCity: '上海',
        positionWorkingExp: '3-5年',
        salary: '面议',
        education: '本科',
        jobDesc: '<div>负责示例研发。<br><div>编写单元测试。</div></div>',
      },
      detailedCompany: { companyNumber: 'TEST_COMPANY', companyName: '示例公司' },
    },
  },
};

/** 生产任务装配和隔离 SQLite；浏览器借用及上游响应采用合成数据。 */
it.each(['campus', 'selection', 'search', '51job'] as const)(
  '真实任务读取并保存 %s HTTP 职位',
  async (mode) => {
    const provider = mode === '51job' ? '51job' : 'zhilian';
    const externalId = mode === '51job' ? '100' : mode === 'search' ? 'TEST_JOB' : 'CC_TEST';
    const auth = { at: 'fixture-secret-at', rt: 'fixture-secret-rt', d: 'fixture-secret-d' };
    let now = 0;
    const campusDetail = {
      statusCode: 200,
      data: {
        positionDetail: {
          positionNumber: 'CC_TEST',
          positionName: '研发实习生',
          jobDesc: '<p>参与研发。</p><ol><li>编写测试。</li></ol>',
          positionWorkCity: '上海',
          positionWorkingExp: '',
          salary60: '面议',
          education: '本科',
        },
        companyDetail: { companyNumber: 'KA_TEST', companyName: '测试公司' },
      },
    };
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          statusCode: 200,
          data: {
            isEndPage: 1,
            list: [
              {
                number: 'CC_TEST',
                name: '研发实习生',
                companyNumber: 'KA_TEST',
                companyName: '测试公司',
                workCity: '上海',
                salary60: '面议',
                education: '本科',
                workingExp: '',
              },
            ],
          },
        }),
      )
      .mockImplementation(() => Promise.resolve(Response.json(campusDetail)));
    if (mode === 'selection')
      fetcher.mockReset().mockResolvedValueOnce(Response.json(campusDetail));
    const search = searchFixture;
    if (mode === 'search')
      fetcher
        .mockReset()
        .mockResolvedValueOnce(
          Response.json({
            code: 200,
            apiCode: 200,
            data: {
              statusCode: 200,
              isVerification: 0,
              count: 1,
              isEndPage: 1,
              list: [search.row],
            },
          }),
        )
        .mockResolvedValueOnce(Response.json(search.detail));
    if (mode === '51job')
      fetcher.mockReset().mockResolvedValueOnce(
        Response.json({
          status: '1',
          resultbody: {
            job: {
              totalCount: 1,
              items: [
                {
                  jobId: '100',
                  coId: '200',
                  jobName: '开发工程师',
                  companyName: '测试公司',
                  jobAreaString: '上海',
                  provideSalaryString: '面议',
                  workYearString: '',
                  degreeString: '本科',
                  jobHref: 'https://jobs.51job.com/shanghai/100.html?req=private',
                  jobDescribe: '参与研发并编写测试。',
                },
              ],
            },
          },
        }),
      );
    const job51 = new Job51HttpSession({ fetch: fetcher });
    if (mode === '51job')
      job51.offer({
        url: 'https://we.51job.com/api/job/search-pc?api_key=51job&pageNum=1&pageSize=20',
        headers: { cookie: 'fixture-cookie' },
      });
    const connect = vi
      .spyOn(
        mode === '51job' ? Job51CdpSessionProvider.prototype : ZhilianCdpSessionProvider.prototype,
        'connect',
      )
      .mockImplementation(() =>
        Promise.resolve(
          mode === '51job'
            ? job51
            : mode === 'selection'
              ? new ZhilianCampusSelectionSession({
                  selection: {
                    externalJobId: externalId,
                    title: '研发实习生',
                    company: '测试公司',
                  },
                  auth,
                  fetch: fetcher,
                })
              : mode === 'search'
                ? new ZhilianSearchHttpSession({
                    templates: search.templates,
                    fetch: fetcher,
                    now: () => (now += 5001),
                  })
                : new ZhilianCampusHttpSession({
                    fetch: fetcher,
                    now: () => (now += 30_001),
                    template: {
                      url: 'https://cgate.zhaopin.com/positionbusiness/searchRecommendCampus/searchRecommendCampusPcSubject',
                      headers: {
                        'x-zp-at': auth.at,
                        'x-zp-rt': auth.rt,
                        'x-zp-platform': '14',
                        'x-zp-business-system': '40',
                      },
                      body: JSON.stringify({
                        ...auth,
                        identity: '1',
                        filterMinSalary: 1,
                        resumeNumber: 'fixture',
                        subjectType: 1,
                        eventScenario: 'campusPcRecommend',
                        pageIndex: 1,
                        pageSize: 20,
                        browsedJobNumbers: '',
                        clickedJobNumbers: [],
                        channel: 'xiaoyuan',
                        platform: '14',
                        version: '0.0.0',
                      }),
                    },
                  }),
        ),
      );
    await verifySession(provider, {
      externalId,
      repeat: mode === 'selection' || mode === 'campus',
    });
    expect(connect).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledTimes(mode === 'campus' ? 4 : mode === 'search' ? 2 : 1);
  },
  90000,
);

it('猎聘 HTTP 批次自动入库，官网和其他平台查询保持隔离', async () => {
  let now = 0;
  let requests = 0;
  const url = 'https://www.liepin.com/job/1980000001.shtml';
  const title = '开发实习生';
  const company = '测试公司';
  const description = '参与业务系统开发、测试与文档编写，学习工程协作规范。';
  const session = new LiepinRecommendationHttpSession({
    template: {
      url: 'https://api-c.liepin.com/api/com.liepin.csearch.home-recommend-job-new',
      body: JSON.stringify({
        data: {
          operateKind: 'LOGIN',
          sortType: 'PC_STU_HP_MIX',
          selectedExpect: '{}',
          existFallbackResult: false,
        },
      }),
    },
    readHeaders: () => Promise.resolve({ cookie: 'session=private-liepin-fixture' }),
    now: () => (now += 5001),
    fetch: (_url, init) => {
      requests++;
      return Promise.resolve(
        init?.method === 'POST'
          ? Response.json({
              flag: 1,
              data: {
                data: [
                  {
                    job: {
                      jobId: 80000001,
                      title,
                      link: url,
                      dq: '成都',
                      salary: '面议',
                      requireEduLevel: '本科',
                    },
                    comp: { compId: 123, compName: company },
                  },
                ],
                addData: [],
                hasNextPage: false,
              },
            })
          : new Response(
              `<script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', title, url, identifier: { propertyID: 'liepin.com', value: '80000001' }, hiringOrganization: { name: company, sameAs: 'https://www.liepin.com/company/123/' }, description })}</script>`,
              { headers: { 'content-type': 'text/html' } },
            ),
      );
    },
  });
  const connect = vi
    .spyOn(LiepinCdpSessionProvider.prototype, 'connect')
    .mockResolvedValue(session);
  await verifySession('liepin', { description });
  expect(connect).toHaveBeenCalledOnce();
  expect(requests).toBe(2);
}, 90000);
