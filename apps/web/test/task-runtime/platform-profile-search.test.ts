import {
  ProfilePlatformSearchProvider,
  platformProfileSearchPlan,
} from '@jobhunter/matching/profile-platform-search';
import { expect, it, vi } from 'vitest';
import {
  PlatformError,
  type PlatformCandidate,
  type PlatformSessionProvider,
} from '@jobhunter/recruitment/platform-contracts';
import type { CandidateProfileRecord, ProfileVersionRecord } from '@jobhunter/user/ports/profiles';
import { makeCandidateProfile } from '@jobhunter/user/testing';
import { connectPlatformProfileSearch } from '@jobhunter/recruitment/platform-application/platform-profile-search';
import {
  PlatformBrowsingService,
  type PlatformRepository,
} from '@jobhunter/recruitment/platform-application/platforms';

/** 一般匹配偏好不应变成平台的硬性条件。 */
const preferences = {
  locations: ['上海'],
  companySizes: [],
  employmentTypes: ['全职'],
  excludedTerms: ['评分排除词'],
  remoteAccepted: null,
};

/** 测试身份只覆盖默认资料选择、搜索词和偏好，不构造真实简历内容。 */
function profileFixture(
  roles?: string[],
  platformFilters?: ProfileVersionRecord['effective']['preferences']['platformFilters'],
): Parameters<typeof platformProfileSearchPlan>[0] {
  return {
    listProfiles: () =>
      [
        { id: 'first', createdAt: 1 },
        { id: 'second', createdAt: 2 },
      ] as CandidateProfileRecord[],
    getCurrentVersion: (id) =>
      ({
        id: `${id}-version`,
        effective: makeCandidateProfile({
          targetRoles: ['研发'],
          matchingConstraints: {
            targetSubfamily: '后端开发',
            graduationYear: null,
            studentStatus: null,
            internshipDaysPerWeek: null,
            internshipMonths: null,
            availableFrom: null,
          },
          intendedRoles: id === 'first' ? roles : ['不应使用的岗位'],
          preferences: { ...preferences, platformFilters },
        }),
      }) as ProfileVersionRecord,
  };
}

/** 两个关键词有同一职位，必须只保留一次详情。 */
function candidate(id: string): PlatformCandidate {
  return {
    externalJobId: id,
    externalCompanyId: 'company',
    title: '工程师',
    company: '企业',
    city: '北京',
    salary: '',
    experience: '',
    education: '',
    sourceUrl: `https://example.com/${id}`,
  };
}

it('只使用默认第一份资料的具体意向词并去重', () => {
  expect(
    platformProfileSearchPlan(
      profileFixture([' 大模型算法工程师 ', '大模型算法工程师', 'Agent 开发工程师']),
    ),
  ).toEqual({
    profileVersionId: 'first-version',
    keywords: ['大模型算法工程师', 'Agent 开发工程师'],
  });
  expect(() => platformProfileSearchPlan(profileFixture([]))).toThrow(PlatformError);
  // 旧资料即使有类别及细分岗位，也不能据此补齐缺失的具体意向。
  expect(() => platformProfileSearchPlan(profileFixture())).toThrow(
    expect.objectContaining({ reason: 'query_required' }),
  );
  let broadError: unknown;
  try {
    platformProfileSearchPlan(profileFixture(['研发']));
  } catch (error) {
    broadError = error;
  }
  expect(broadError).toMatchObject({ category: 'session_unavailable', reason: 'query_too_broad' });
  expect(() =>
    platformProfileSearchPlan(
      profileFixture(Array.from({ length: 11 }, (_, i) => `岗位${String(i)}`)),
    ),
  ).toThrow(PlatformError);
});

it('只投影明确设置的平台条件，全部清空后不再投影', () => {
  const roles = ['算法工程师'];
  const empty = {
    blockedCompanies: [],
    excludedTitleTerms: [],
    recruitmentCategories: [],
    minMonthlySalary: null,
    maxMonthlySalary: null,
  };
  const plan = { profileVersionId: 'first-version', keywords: roles };
  expect(platformProfileSearchPlan(profileFixture(roles, empty))).toStrictEqual(plan);
  const filters = {
    blockedCompanies: ['示例公司'],
    excludedTitleTerms: ['外包'],
    recruitmentCategories: ['internship' as const],
    minMonthlySalary: 8000,
    maxMonthlySalary: null,
  };
  expect(platformProfileSearchPlan(profileFixture(roles, filters))).toStrictEqual({
    ...plan,
    filters,
  });
  const salaryOnly = { ...empty, maxMonthlySalary: 0 };
  expect(platformProfileSearchPlan(profileFixture(roles, salaryOnly)).filters).toEqual(salaryOnly);
});

it('每词独立读取一批，跨词重复职位只请求一次详情', async () => {
  const detail = vi.fn((id: string) =>
    Promise.resolve({ ...candidate(id), description: '完整正文' }),
  );
  const first = {
    readNext: vi
      .fn()
      .mockResolvedValueOnce({ candidates: [candidate('a'), candidate('b')], hasMore: true })
      .mockResolvedValueOnce({ candidates: [candidate('c')], hasMore: false }),
    readDetail: detail,
    disconnect: vi.fn(),
  };
  const second = {
    readNext: vi
      .fn()
      .mockResolvedValueOnce({ candidates: [candidate('b'), candidate('d')], hasMore: false }),
    readDetail: detail,
    discardDetail: vi.fn(),
    disconnect: vi.fn(),
  };
  const connect = vi
    .fn<PlatformSessionProvider['connect']>()
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce(second);
  const provider: PlatformSessionProvider = { connect };
  const signal = new AbortController().signal;
  const session = await connectPlatformProfileSearch(
    provider,
    {
      profileVersionId: 'version',
      keywords: ['算法工程师', 'Agent 工程师'],
    },
    {},
    signal,
  );
  expect(connect.mock.calls.map(([input]) => input.search?.keyword)).toEqual([
    '算法工程师',
    'Agent 工程师',
  ]);
  const batch = await session.readNext(signal);
  expect(batch.candidates.map((row) => row.externalJobId)).toEqual(['a', 'b', 'd']);
  expect(batch.searchBatches).toEqual([
    { keyword: '算法工程师', count: 2, hasMore: true },
    { keyword: 'Agent 工程师', count: 2, hasMore: false },
  ]);
  await session.readDetail('b', signal);
  expect(detail).toHaveBeenCalledTimes(1);
  expect(second.discardDetail).toHaveBeenCalledExactlyOnceWith('b');
  const next = await session.readNext(signal);
  expect(next.candidates.map((row) => row.externalJobId)).toEqual(['c']);
  expect(second.readNext).toHaveBeenCalledTimes(1);
  session.disconnect();
  expect(first.disconnect).toHaveBeenCalledOnce();
  expect(second.disconnect).toHaveBeenCalledOnce();
});

it('关键词合并前拒绝同公开职位及公司却指向不同内部编号的候选', async () => {
  const discardDetail = vi.fn();
  const session = await connectPlatformProfileSearch(
    {
      connect: ({ search }) =>
        Promise.resolve({
          readNext: () => Promise.resolve({ candidates: [candidate('same')], hasMore: true }),
          detailEvidence: () => ({ internalId: search?.keyword === '算法' ? '123' : '456' }),
          readDetail: vi.fn(),
          disconnect: vi.fn(),
          discardDetail,
        }),
    },
    { profileVersionId: 'version', keywords: ['算法', '后端'] },
    {},
    new AbortController().signal,
  );
  await expect(session.readNext(new AbortController().signal)).rejects.toMatchObject({
    category: 'parse_changed',
    reason: 'duplicate_identity',
  });
  expect(discardDetail).not.toHaveBeenCalled();
});

it('任一关键词达到会话容量就上报整轮无法继续', async () => {
  const signal = new AbortController().signal;
  const session = await connectPlatformProfileSearch(
    {
      connect: ({ search }) =>
        Promise.resolve({
          readNext: () =>
            Promise.resolve({
              candidates: [],
              hasMore: true,
              capacityReached: search?.keyword === '算法',
            }),
          readDetail: vi.fn(),
          disconnect: vi.fn(),
        }),
    },
    { profileVersionId: 'version', keywords: ['算法', '后端'] },
    {},
    signal,
  );
  await expect(session.readNext(signal)).resolves.toMatchObject({
    hasMore: true,
    capacityReached: true,
  });
});

it('任一词连接失败时释放此前已经建立的搜索会话', async () => {
  const prior = { readNext: vi.fn(), readDetail: vi.fn(), disconnect: vi.fn() };
  const provider: PlatformSessionProvider = {
    connect: vi
      .fn()
      .mockResolvedValueOnce(prior)
      .mockRejectedValueOnce(new PlatformError('session_unavailable')),
  };
  await expect(
    connectPlatformProfileSearch(
      provider,
      {
        profileVersionId: 'version',
        keywords: ['算法', '后端'],
      },
      {},
      new AbortController().signal,
    ),
  ).rejects.toBeInstanceOf(PlatformError);
  expect(prior.disconnect).toHaveBeenCalledOnce();
});

it('单个关键词本批内部重复职位仍报告协议变化', async () => {
  const session = await connectPlatformProfileSearch(
    {
      connect: vi.fn().mockResolvedValue({
        readNext: vi.fn().mockResolvedValue({
          candidates: [candidate('same'), candidate('same')],
          hasMore: false,
        }),
        readDetail: vi.fn(),
        disconnect: vi.fn(),
      }),
    },
    { profileVersionId: 'version', keywords: ['算法工程师'] },
    {},
    new AbortController().signal,
  );
  await expect(session.readNext(new AbortController().signal)).rejects.toMatchObject({
    category: 'parse_changed',
  });
});

it('无默认资料时在建立浏览器连接前拒绝搜索', async () => {
  let generation = 1;
  const connect = vi.fn<PlatformSessionProvider['connect']>();
  const service = new PlatformBrowsingService(
    { connect },
    {
      reset: () => ++generation,
      generation: () => generation,
      setStatus: vi.fn(),
      recordProgress: vi.fn(),
      save: vi.fn(),
    },
    Date.now,
    new ProfilePlatformSearchProvider({ listProfiles: () => [], getCurrentVersion: () => null }),
  );
  await expect(
    service.execute(
      { action: 'acquire', generation, profileSearch: true },
      'task',
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ reason: 'profile_required' });
  expect(connect).not.toHaveBeenCalled();
});

it('资料搜索按词合并后入库，资料版本变化不沿用旧游标', async () => {
  let generation = 1;
  let versionId = 'first-version';
  const save = vi.fn<PlatformRepository['save']>((detail) => detail.externalJobId);
  const repository: PlatformRepository = {
    reset: () => ++generation,
    generation: () => generation,
    setStatus: vi.fn(),
    recordProgress: vi.fn(),
    save,
  };
  const readDetail = vi.fn((id: string) =>
    Promise.resolve({ ...candidate(id), description: '完整正文' }),
  );
  const connect = vi.fn<PlatformSessionProvider['connect']>((input) =>
    Promise.resolve({
      readNext: vi.fn().mockResolvedValue({
        candidates:
          input.search?.keyword === '算法工程师'
            ? [candidate('a'), candidate('shared')]
            : [candidate('shared'), candidate('b')],
        hasMore: true,
      }),
      readDetail,
      disconnect: vi.fn(),
    }),
  );
  const profiles = {
    listProfiles: () => [{ id: 'first' }] as CandidateProfileRecord[],
    getCurrentVersion: () =>
      ({
        id: versionId,
        effective: makeCandidateProfile({
          targetRoles: ['研发'],
          intendedRoles: ['算法工程师', 'Agent 工程师'],
          preferences,
        }),
      }) as ProfileVersionRecord,
  };
  const service = new PlatformBrowsingService(
    { connect },
    repository,
    Date.now,
    new ProfilePlatformSearchProvider(profiles),
  );
  const signal = new AbortController().signal;
  const result = await service.execute(
    { action: 'acquire', generation, profileSearch: true },
    'task-one',
    signal,
  );
  expect(result).toMatchObject({
    status: 'available',
    savedCount: 3,
    searchKeywords: ['算法工程师', 'Agent 工程师'],
  });
  expect(result.searchBatches).toHaveLength(2);
  expect(connect.mock.calls.map(([input]) => input.search?.keyword)).toEqual([
    '算法工程师',
    'Agent 工程师',
  ]);
  expect(readDetail).toHaveBeenCalledTimes(3);
  expect(save).toHaveBeenCalledTimes(3);
  versionId = 'updated-version';
  const next = await service.execute(
    { action: 'acquire', generation, profileSearch: true },
    'task-two',
    signal,
  );
  expect(next.progress?.replayedBatches).toBeUndefined();
  expect(next.savedCount).toBe(3);
  expect(connect).toHaveBeenCalledTimes(4);
});

it('日常资料搜索不复用旧推荐连接，失败进度明确要求重连', async () => {
  let generation = 0;
  const readNext = vi.fn();
  const report = vi.fn();
  const service = new PlatformBrowsingService(
    {
      connect: () =>
        Promise.resolve({
          readNext,
          readDetail: vi.fn(),
          disconnect: vi.fn(),
        }),
    },
    {
      reset: () => ++generation,
      generation: () => generation,
      setStatus: vi.fn(),
      recordProgress: report,
      save: vi.fn(),
    },
    Date.now,
    new ProfilePlatformSearchProvider(profileFixture(['算法工程师'])),
  );
  const signal = new AbortController().signal;
  await service.execute({ action: 'connect' }, 'legacy-connect', signal);
  await expect(
    service.execute({ action: 'acquire', generation, profileSearch: true }, 'acquire', signal),
  ).rejects.toMatchObject({ reason: 'query_changed' });
  expect(readNext).not.toHaveBeenCalled();
  expect(report.mock.calls.at(-1)?.[2]).toMatchObject({
    failure: { category: 'session_unavailable', reason: 'query_changed' },
  });
  service.close();
});
