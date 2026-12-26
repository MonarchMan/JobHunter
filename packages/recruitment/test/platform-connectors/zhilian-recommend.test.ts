import { assertExamples } from '../../../../scripts/test/examples.js';
import { expect, it, vi } from 'vitest';
import {
  ZhilianCampusHttpSession,
  type ZhilianCampusRequestTemplate,
} from '../../src/platform/connectors/index.js';

const template: ZhilianCampusRequestTemplate = {
  url: 'https://cgate.zhaopin.com/positionbusiness/searchRecommendCampus/searchRecommendCampusPcSubject?x-zp-page-request-id=one&x-zp-page-request-id=two',
  headers: {
    'x-zp-at': 'secret-at',
    'x-zp-rt': 'secret-rt',
    'x-zp-platform': '14',
    'x-zp-business-system': '40',
    Cookie: 'ignored-secret',
  },
  body: JSON.stringify({
    at: 'secret-at',
    rt: 'secret-rt',
    d: 'secret-d',
    identity: '1',
    filterMinSalary: 1,
    resumeNumber: 'resume-ref',
    subjectType: 3,
    eventScenario: 'pcPurposeRecommend',
    pageIndex: 1,
    pageSize: 20,
    browsedJobNumbers: '',
    clickedJobNumbers: [],
    channel: 'xiaoyuan',
    platform: '14',
    version: '0.0.0',
  }),
};
const row = {
  number: 'CC_TEST',
  name: '测试职位',
  companyNumber: 'KA_TEST',
  companyName: '测试公司',
  workCity: '成都',
  salary60: '面议',
  education: '本科',
  workingExp: '',
};
const detail = {
  statusCode: 200,
  data: {
    positionDetail: {
      positionNumber: 'CC_TEST',
      positionName: '测试职位',
      jobDesc: '开发与测试。',
      positionWorkCity: '成都',
      positionWorkingExp: '',
      salary60: '面议',
      education: '本科',
    },
    companyDetail: { companyNumber: 'KA_TEST', companyName: '测试公司' },
  },
};
/** 使用递增时钟跳过实验节流等待；请求本身完全使用合成响应。 */
function setup(responses: unknown[]): {
  session: ZhilianCampusHttpSession;
  fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
  permits: ReturnType<typeof vi.fn>;
} {
  let now = 0;
  const permits = vi.fn();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(() => Promise.resolve(new Response(JSON.stringify(responses.shift()))));
  return {
    session: new ZhilianCampusHttpSession({
      template,
      fetch: fetcher,
      now: () => (now += 30_001),
      network: {
        run(signal, operation) {
          permits(signal);
          return operation();
        },
      },
    }),
    fetcher,
    permits,
  };
}
it('gets recommendation then requests live detail without replay or prefetch', async () => {
  const { session, fetcher } = setup([
    { statusCode: 200, data: { list: [row], isEndPage: 0 } },
    detail,
  ]);
  const signal = new AbortController().signal;
  const batch = await session.readNext(signal);
  expect(batch.candidates).toHaveLength(1);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect((await session.readDetail('CC_TEST', signal)).externalCompanyId).toBe('KA_TEST');
  expect(fetcher).toHaveBeenCalledTimes(2);
  const calls = fetcher.mock.calls;
  expect(calls[0]?.[0]).toBe(template.url);
  expect(new Headers(calls[0]?.[1]?.headers).has('Cookie')).toBe(false);
  expect(calls[1]?.[0]).toBe(
    'https://cgate.zhaopin.com/positionbusiness/exposure/getPositionDetail',
  );
  expect(JSON.stringify(batch)).not.toContain('secret');
});
assertExamples([
  'https://evil.example/path',
  'https://cgate.zhaopin.com/positionbusiness/searchRecommendCampus/searchRecommendCampusPcSubject?unknown=x',
])('rejects untrusted URL %s', (url) => {
  expect(() => new ZhilianCampusHttpSession({ template: { ...template, url } })).toThrow(
    'parse_changed',
  );
});
it('rejects unknown body fields and inconsistent auth without sending requests', () => {
  expect(
    () =>
      new ZhilianCampusHttpSession({
        template: {
          ...template,
          body: JSON.stringify({ ...JSON.parse(template.body), unknown: 'x' }),
        },
      }),
  ).toThrow('parse_changed');
  expect(
    () =>
      new ZhilianCampusHttpSession({
        template: { ...template, headers: { ...template.headers, 'x-zp-at': 'wrong' } },
      }),
  ).toThrow('parse_changed');
});
assertExamples([
  { list: [], isEndPage: 0 },
  { list: [row, row], isEndPage: 1 },
])('freezes on contradictory or duplicated lists', async (data) => {
  const { session, fetcher } = setup([{ statusCode: 200, data }]);
  await expect(session.readNext(new AbortController().signal)).rejects.toThrow('parse_changed');
  await expect(session.readNext(new AbortController().signal)).rejects.toThrow(
    'session_unavailable',
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('校园推荐统计去重前条数，跨页身份冲突不算普通重复', async () => {
  const next = { ...row, number: 'SECOND' };
  const conflict = { ...row, companyNumber: 'OTHER' };
  const { session } = setup([
    { statusCode: 200, data: { list: [row], isEndPage: 0 } },
    { statusCode: 200, data: { list: [row, next], isEndPage: 0 } },
    { statusCode: 200, data: { list: [conflict, { ...row, number: 'THIRD' }], isEndPage: 1 } },
  ]);
  const signal = new AbortController().signal;
  await session.readNext(signal);
  const observe = vi.fn();
  const batch = await session.readNext(signal, observe);
  expect(batch).toMatchObject({
    candidates: [{ externalJobId: 'SECOND' }],
    receivedCount: 2,
  });
  await expect(session.readNext(signal, observe)).rejects.toMatchObject({
    reason: 'list_identity_conflict',
  });
  expect(observe.mock.calls).toEqual([
    [
      {
        externalJobId: 'CC_TEST',
        title: '测试职位',
        company: '测试公司',
        sourceUrl: 'https://xiaoyuan.zhaopin.com/job/CC_TEST',
      },
      1,
      'duplicate',
    ],
    [batch.candidates[0], 2],
  ]);
  expect(observe.mock.calls[1]?.[0]).toBe(batch.candidates[0]);
});
it('校园推荐达到工作集上限时保留官网分页证据且不再请求', async () => {
  const { session, fetcher } = setup(
    Array.from({ length: 20 }, (_, index) => ({
      statusCode: 200,
      data: { list: [{ ...row, number: String(index) }], isEndPage: 0 },
    })),
  );
  const signal = new AbortController().signal;
  for (let index = 0; index < 19; index++) await session.readNext(signal);
  expect(await session.readNext(signal)).toMatchObject({ hasMore: true, capacityReached: true });
  await expect(session.readNext(signal)).rejects.toThrow('session_unavailable');
  expect(fetcher).toHaveBeenCalledTimes(20);
});
it('counts anonymous companies and rejects a repeated anonymous page', async () => {
  const card = {
    ...row,
    companyNumber: '',
    campusJobDetail: { companyName: '校园展示名', companyNumber: '' },
  };
  const page = { statusCode: 200, data: { list: [card], isEndPage: 0 } };
  const { session } = setup([page, page]);
  const observe = vi.fn();
  expect(await session.readNext(new AbortController().signal, observe)).toMatchObject({
    candidates: [],
    hasMore: true,
    skippedMissingCompanyId: 1,
  });
  expect(observe).toHaveBeenCalledWith(
    {
      externalJobId: 'CC_TEST',
      title: '测试职位',
      company: '校园展示名',
      sourceUrl: 'https://xiaoyuan.zhaopin.com/job/CC_TEST',
    },
    1,
    'missing_company',
  );
  await expect(session.readNext(new AbortController().signal)).rejects.toThrow('parse_changed');
});
it('continues after a malformed campus description without replaying the candidate', async () => {
  const invalid = structuredClone(detail);
  invalid.data.positionDetail.jobDesc = '<p>未闭合';
  const valid = structuredClone(detail);
  valid.data.positionDetail.positionNumber = 'SECOND';
  const { session, fetcher, permits } = setup([
    { statusCode: 200, data: { list: [row, { ...row, number: 'SECOND' }], isEndPage: 1 } },
    invalid,
    valid,
  ]);
  const signal = new AbortController().signal;
  const observe = vi.fn();
  await session.readNext(signal, observe);
  await expect(session.readDetail('CC_TEST', signal)).rejects.toMatchObject({
    category: 'parse_changed',
    reason: 'detail_description_format',
  });
  expect((await session.readDetail('SECOND', signal)).externalJobId).toBe('SECOND');
  expect(observe).toHaveBeenCalledTimes(2);
  // 末页检查与读取内存详情均不再申请网络名额。
  expect((await session.readNext(signal)).candidates).toEqual([]);
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(permits).toHaveBeenCalledTimes(3);
});

it('freezes on a company mismatch before parsing an invalid campus description', async () => {
  const invalid = structuredClone(detail);
  invalid.data.positionDetail.jobDesc = '&unknown;';
  invalid.data.companyDetail.companyNumber = 'other';
  const { session, fetcher } = setup([
    { statusCode: 200, data: { list: [row], isEndPage: 1 } },
    invalid,
  ]);
  const signal = new AbortController().signal;
  await session.readNext(signal);
  await expect(session.readDetail('CC_TEST', signal)).rejects.toMatchObject({
    category: 'parse_changed',
    reason: 'detail_identity_mismatch',
  });
  await expect(session.readNext(signal)).rejects.toThrow('session_unavailable');
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it('does not request undiscovered IDs', async () => {
  const { session, fetcher } = setup([]);
  await expect(session.readDetail('other', new AbortController().signal)).rejects.toThrow(
    'session_unavailable',
  );
  expect(fetcher).not.toHaveBeenCalled();
});
