import {
  ProfilePlatformSearchProvider,
  platformProfileSearchPlan,
} from '@jobhunter/matching/profile-platform-search';
import { expect, it, vi, describe } from 'vitest';
import {
  PlatformError,
  type PlatformCandidate,
  type PlatformSession,
  type PlatformSessionProvider,
} from '@jobhunter/recruitment/platform-contracts';
import type { CandidateProfileRecord, ProfileVersionRecord } from '@jobhunter/user/ports/profiles';
import { makeCandidateProfile } from '@jobhunter/user/testing';
import { connectPlatformProfileSearch } from '@jobhunter/recruitment/platform-application/platform-profile-search';
import { PlatformBrowsingService } from '@jobhunter/recruitment/platform-application/platforms';
import { ProfileJobIntakePolicy } from '@jobhunter/matching/profile-job-intake-policy';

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
  expect(() => platformProfileSearchPlan(profileFixture(['研发']))).toThrow(
    expect.objectContaining({ category: 'session_unavailable', reason: 'query_too_broad' }),
  );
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

/** 用各关键词的批次和身份证据模拟同一轮多词搜索。 */
async function readBatch(
  session: (
    keyword?: string,
  ) => Pick<PlatformSession, 'readNext' | 'detailEvidence' | 'discardDetail'>,
  keywords = ['算法', '后端'],
): ReturnType<PlatformSession['readNext']> {
  const signal = new AbortController().signal;
  const connected = await connectPlatformProfileSearch(
    {
      connect: ({ search }) =>
        Promise.resolve({
          ...session(search?.keyword),
          readDetail: vi.fn(),
          disconnect: vi.fn(),
        }),
    },
    { profileVersionId: 'version', keywords },
    {},
    signal,
  );
  return connected.readNext(signal);
}
it('关键词合并前拒绝同公开职位及公司却指向不同内部编号的候选', async () => {
  const discardDetail = vi.fn();
  await expect(
    readBatch((keyword) => ({
      readNext: () => Promise.resolve({ candidates: [candidate('same')], hasMore: true }),
      detailEvidence: () => ({ internalId: keyword === '算法' ? '123' : '456' }),
      discardDetail,
    })),
  ).rejects.toMatchObject({
    category: 'parse_changed',
    reason: 'duplicate_identity',
  });
  expect(discardDetail).not.toHaveBeenCalled();
});

it('任一关键词达到会话容量就上报整轮无法继续', async () => {
  await expect(
    readBatch((keyword) => ({
      readNext: () =>
        Promise.resolve({ candidates: [], hasMore: true, capacityReached: keyword === '算法' }),
    })),
  ).resolves.toMatchObject({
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
  await expect(
    readBatch(
      () => ({
        readNext: () =>
          Promise.resolve({ candidates: [candidate('same'), candidate('same')], hasMore: false }),
      }),
      ['算法工程师'],
    ),
  ).rejects.toMatchObject({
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

describe('ProfileJobIntakePolicy', () => {
  it('按统一一级分类接收行业插件方向，忽略无法确认职责的泛职称', () => {
    const policy = new ProfileJobIntakePolicy({
      currentTargetRoles: () => ['电芯工艺', '薄膜工艺', '生产计划', '设备维修工程师', '工程师'],
    });
    expect(policy.allowedJobFamilies()).toEqual(['工艺', '生产', '设备']);
    expect(policy.accepts({ jobFamily: '研发' })).toBe(false);
  });
  it('按当前目标归并岗位族，画像变更后不沿用上一次范围', () => {
    let roles = ['大模型算法', '大模型应用开发'];
    const policy = new ProfileJobIntakePolicy({ currentTargetRoles: () => roles });
    expect(policy.allowedJobFamilies()).toEqual(['研发']);
    expect(policy.accepts({ jobFamily: '研发' })).toBe(true);
    expect(policy.accepts({ jobFamily: '产品' })).toBe(false);
    const snapshot = policy.snapshot();
    roles = ['产品经理'];
    expect(snapshot.accepts({ jobFamily: '研发' })).toBe(true);
    expect(snapshot.allowedJobFamilies()).toEqual(['研发']);
    expect(policy.allowedJobFamilies()).toEqual(['产品']);
    expect(policy.accepts({ jobFamily: '研发' })).toBe(false);
  });

  it('没有明确的目标岗位时不接收职位', () => {
    const policy = new ProfileJobIntakePolicy({ currentTargetRoles: () => [] });
    expect(policy.allowedJobFamilies()).toEqual([]);
    expect(policy.isReady()).toBe(false);
    expect(policy.accepts({ jobFamily: '研发' })).toBe(false);
  });
});
