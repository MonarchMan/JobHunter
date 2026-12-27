import { assertExamples } from '../../../../scripts/test/examples.js';
import { expect, it, vi } from 'vitest';
import {
  parseZhilianCampusDetail,
  ZhilianCampusSelectionSession,
  ZhilianCampusHttpSession,
  type ZhilianCampusRequestTemplate,
} from '../../src/platform/connectors/index.js';

const selection = { externalJobId: 'CC_TEST', title: '研发实习生', company: '测试企业' };
/** 合成夹具只包含公开职位字段，禁止落盘账号令牌和真实 HR 信息。 */
const fixture = {
  statusCode: 200,
  data: {
    positionDetail: {
      positionNumber: 'CC_TEST',
      positionName: '研发实习生',
      jobDesc: '开发系统。<br>编写测试。',
      positionWorkCity: '成都',
      positionWorkingExp: '',
      salary60: '面议',
      education: '本科',
    },
    companyDetail: { companyNumber: 'KA_TEST', companyName: '测试企业' },
  },
};
/** 每例独立副本，避免破坏性字段测试污染其他用例。 */
const result = (): typeof fixture => structuredClone(fixture);

it('verifies selected identity and converts only known line-break markup', () => {
  expect(parseZhilianCampusDetail(selection, result())).toMatchObject({
    externalCompanyId: 'KA_TEST',
    description: '开发系统。\n编写测试。',
    sourceUrl: 'https://xiaoyuan.zhaopin.com/job/CC_TEST',
  });
});

it('preserves paragraphs and ordered lists used by the formerly rejected detail', () => {
  const raw = result();
  raw.data.positionDetail.jobDesc =
    '<p>岗位职责</p><ol> <li>开发接口。</li> <li>编写测试。</li></ol>基本要求<ol><li>熟悉 Java。</li></ol><p><br></p><p>团队协作。<br></p>';
  expect(parseZhilianCampusDetail(selection, raw).description).toBe(
    '岗位职责\n1. 开发接口。\n2. 编写测试。\n基本要求\n1. 熟悉 Java。\n团队协作。',
  );
});

it('keeps comparison symbols in ordinary text', () => {
  const raw = result();
  raw.data.positionDetail.jobDesc = '性能 > 100，延迟 < 5。';
  expect(parseZhilianCampusDetail(selection, raw).description).toBe('性能 > 100，延迟 < 5。');
});

it('decodes named and numeric campus entities after validating formatting', () => {
  const raw = result();
  raw.data.positionDetail.jobDesc =
    '<p>设计&nbsp;&amp; 实现</p>延迟 &lt; 10，吞吐 &#x3E; 100<br>&quot;需求&quot; &#39;测试&apos;';
  expect(parseZhilianCampusDetail(selection, raw).description).toBe(
    '设计 & 实现\n延迟 < 10，吞吐 > 100\n"需求" \'测试\'',
  );
});

assertExamples([
  '<p onclick="run()">正文</p>',
  '<ol><li>正文</ol>',
  '<li>正文</li>',
  '<ul><li>正文</li></ul>',
  '<p>未闭合',
  '<p>&unknown;</p>',
  '<p>&nbsp;</p>',
  '&#0;',
  '&#xD800;',
  '&#x110000;',
  '&#-1;',
  '&#x1fg;',
  '<p><br></p>',
])('rejects unsupported or malformed markup: %s', (description) => {
  const raw = result();
  raw.data.positionDetail.jobDesc = description;
  expect(() => parseZhilianCampusDetail(selection, raw)).toThrow('parse_changed');
});

assertExamples(['positionNumber', 'positionName', 'jobDesc'] as const)(
  'rejects incompatible position field %s',
  (field) => {
    const raw = result();
    raw.data.positionDetail[field] = '';
    expect(() => parseZhilianCampusDetail(selection, raw)).toThrow('parse_changed');
  },
);

it('rejects company mismatch and unknown HTML instead of silently rewriting', () => {
  const raw = result();
  raw.data.companyDetail.companyName = '其他公司';
  expect(() => parseZhilianCampusDetail(selection, raw)).toThrow('parse_changed');
  raw.data.companyDetail.companyName = selection.company;
  raw.data.positionDetail.jobDesc = '<script>alert(1)</script>';
  expect(() => parseZhilianCampusDetail(selection, raw)).toThrow('parse_changed');
});

assertExamples([
  [2024, 'access_blocked'],
  [210, 'upstream_error'],
] as const)('classifies business code %s without exposing raw errors', (statusCode, category) => {
  expect(() =>
    parseZhilianCampusDetail(selection, { statusCode, statusDescription: 'private secret' }),
  ).toThrow(category);
});

it('reads one selected detail once and releases credentials without claiming pagination', async ({
  signal,
}) => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(result())));
  const session = new ZhilianCampusSelectionSession({
    selection,
    auth: { at: 'private-at', rt: 'private-rt', d: 'private-d' },
    fetch: fetcher,
  });
  const batch = await session.readNext(signal);
  expect(batch.candidates).toHaveLength(1);
  expect(batch.hasMore).toBe(false);
  expect(JSON.stringify(batch)).not.toContain('private-');
  expect(await session.readNext(signal)).toEqual({ candidates: [], hasMore: false });
  expect((await session.readDetail('CC_TEST', signal)).description).toContain('\n');
  expect(fetcher).toHaveBeenCalledTimes(1);
  const call = fetcher.mock.calls[0];
  if (!call) throw new Error('Expected one request');
  const [url, init] = call;
  expect(url).toBe('https://cgate.zhaopin.com/positionbusiness/exposure/getPositionDetail');
  expect(init?.redirect).toBe('manual');
  expect(new Headers(init?.headers).has('Cookie')).toBe(false);
  await expect(session.readDetail('other', signal)).rejects.toThrow('session_unavailable');
  session.disconnect();
  await expect(session.readDetail('CC_TEST', signal)).rejects.toThrow('session_unavailable');
});

assertExamples([
  new Response('<script>verification</script>'),
  new Response('blocked', { status: 403 }),
  new Response('slow', { status: 429 }),
  new Response('redirect', { status: 302 }),
  new Response('x'.repeat(2 * 1024 * 1024 + 1)),
])('freezes after invalid transport without retrying', async (response) => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
  const session = new ZhilianCampusSelectionSession({
    selection,
    auth: { at: 'a', rt: 'r', d: 'd' },
    fetch: fetcher,
  });
  await expect(session.readNext(new AbortController().signal)).rejects.toThrow();
  await expect(session.readNext(new AbortController().signal)).rejects.toThrow(
    'session_unavailable',
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
});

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
  name: '研发实习生',
  companyNumber: 'KA_TEST',
  companyName: '测试企业',
  workCity: '成都',
  salary60: '面议',
  education: '本科',
  workingExp: '',
};
const detail = fixture;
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
it('gets recommendation then requests live detail without replay or prefetch', async ({
  signal,
}) => {
  const { session, fetcher } = setup([
    { statusCode: 200, data: { list: [row], isEndPage: 0 } },
    detail,
  ]);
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
it('校园推荐统计去重前条数，跨页身份冲突不算普通重复', async ({ signal }) => {
  const next = { ...row, number: 'SECOND' };
  const conflict = { ...row, companyNumber: 'OTHER' };
  const { session } = setup([
    { statusCode: 200, data: { list: [row], isEndPage: 0 } },
    { statusCode: 200, data: { list: [row, next], isEndPage: 0 } },
    { statusCode: 200, data: { list: [conflict, { ...row, number: 'THIRD' }], isEndPage: 1 } },
  ]);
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
        title: '研发实习生',
        company: '测试企业',
        sourceUrl: 'https://xiaoyuan.zhaopin.com/job/CC_TEST',
      },
      1,
      'duplicate',
    ],
    [batch.candidates[0], 2],
  ]);
  expect(observe.mock.calls[1]?.[0]).toBe(batch.candidates[0]);
});
it('校园推荐达到工作集上限时保留官网分页证据且不再请求', async ({ signal }) => {
  const { session, fetcher } = setup(
    Array.from({ length: 20 }, (_, index) => ({
      statusCode: 200,
      data: { list: [{ ...row, number: String(index) }], isEndPage: 0 },
    })),
  );
  for (let index = 0; index < 19; index++) await session.readNext(signal);
  expect(await session.readNext(signal)).toMatchObject({ hasMore: true, capacityReached: true });
  await expect(session.readNext(signal)).rejects.toThrow('session_unavailable');
  expect(fetcher).toHaveBeenCalledTimes(20);
});
it('counts anonymous companies and rejects a repeated anonymous page', async ({ signal }) => {
  const card = {
    ...row,
    companyNumber: '',
    campusJobDetail: { companyName: '校园展示名', companyNumber: '' },
  };
  const page = { statusCode: 200, data: { list: [card], isEndPage: 0 } };
  const { session } = setup([page, page]);
  const observe = vi.fn();
  expect(await session.readNext(signal, observe)).toMatchObject({
    candidates: [],
    hasMore: true,
    skippedMissingCompanyId: 1,
  });
  expect(observe).toHaveBeenCalledWith(
    {
      externalJobId: 'CC_TEST',
      title: '研发实习生',
      company: '校园展示名',
      sourceUrl: 'https://xiaoyuan.zhaopin.com/job/CC_TEST',
    },
    1,
    'missing_company',
  );
  await expect(session.readNext(signal)).rejects.toThrow('parse_changed');
});
it('continues after a malformed campus description without replaying the candidate', async ({
  signal,
}) => {
  const invalid = structuredClone(detail);
  invalid.data.positionDetail.jobDesc = '<p>未闭合';
  const valid = structuredClone(detail);
  valid.data.positionDetail.positionNumber = 'SECOND';
  const { session, fetcher, permits } = setup([
    { statusCode: 200, data: { list: [row, { ...row, number: 'SECOND' }], isEndPage: 1 } },
    invalid,
    valid,
  ]);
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

it('freezes on a company mismatch before parsing an invalid campus description', async ({
  signal,
}) => {
  const invalid = structuredClone(detail);
  invalid.data.positionDetail.jobDesc = '&unknown;';
  invalid.data.companyDetail.companyNumber = 'other';
  const { session, fetcher } = setup([
    { statusCode: 200, data: { list: [row], isEndPage: 1 } },
    invalid,
  ]);
  await session.readNext(signal);
  await expect(session.readDetail('CC_TEST', signal)).rejects.toMatchObject({
    category: 'parse_changed',
    reason: 'detail_identity_mismatch',
  });
  await expect(session.readNext(signal)).rejects.toThrow('session_unavailable');
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it('does not request undiscovered IDs', async ({ signal }) => {
  const { session, fetcher } = setup([]);
  await expect(session.readDetail('other', signal)).rejects.toThrow('session_unavailable');
  expect(fetcher).not.toHaveBeenCalled();
});
