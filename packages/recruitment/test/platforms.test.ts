import { assertExamples } from '../../../scripts/test/examples.js';
import { expect, it, vi, type Mock } from 'vitest';
import { parseId, SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import {
  createSafeLogger,
  createThreadLogChannel,
  createThreadLogger,
  redactLogValue,
} from '@jobhunter/common/logging';
import {
  observePlatformWindows,
  platformWindowReporter,
  recordPlatformRequest,
} from '../src/platform/application/platform-requests.js';
import { platformScopeHash } from '../src/platform/application/platform-checkpoint.js';
import {
  recordPlatformCacheMiss,
  recordPlatformTiming,
} from '../src/platform/application/platform-metrics.js';
import {
  platformCommandSchema,
  platformProviderKeys,
} from '@jobhunter/recruitment/contracts/platform';
import {
  PlatformCompanyIdentityUnavailable,
  PlatformError,
  PlatformJobParseError,
  PlatformJobPaused,
  PlatformTargetSelectionRequired,
  type PlatformJobDetail,
  type PlatformSession,
} from '@jobhunter/recruitment/platform-contracts';
import {
  bossCommandSchema,
  BossPlatformService,
  createBossPlatformTaskHandler,
  createPlatformTaskHandler,
  type PlatformResult,
  type PlatformRepository,
} from '@jobhunter/recruitment/platform-application/platforms';
import {
  platformResponseText,
  withPlatformResponseDiagnostics,
} from '../src/platform/application/response-diagnostics.js';

const search = { keyword: '工程师', city: '' };
assertExamples([
  ['boss', { search }, true],
  ['boss', { search, acquisitionMode: 'http' }, false],
  ['boss', { profileSearch: true, acquisitionMode: 'http' }, false],
  ['liepin', { targetId: 'page' }, false],
  ['liepin', { targetId: 'page', acquisitionMode: 'http' }, true],
  ['liepin', { profileSearch: true }, true],
  ['zhilian', { search: { ...search, city: '530' } }, true],
  ['zhilian', { search, acquisitionMode: 'http' }, false],
  ['51job', { search: { ...search, city: '530' } }, false],
  ['51job', { search, targetId: 'page' }, false],
  ['51job', { profileSearch: true, targetId: 'page' }, false],
  ['boss', { search, profileSearch: true }, false],
] as const)('%s 的插件连接参数 %j 在任务发布与领取时遵守同一规则', (key, options, accepted) => {
  const command = { action: 'connect', ...options };
  expect(platformCommandSchema(key).safeParse(command).success).toBe(accepted);
  const handler = createPlatformTaskHandler(key, { execute: vi.fn() });
  if (accepted) expect(handler.payloadSchema.parse(command)).toMatchObject(command);
  else expect(() => handler.payloadSchema.parse(command)).toThrow();
});

it('各平台均可复用已有代次，手动恢复只对支持它的插件开放', () => {
  const resume = {
    action: 'resume',
    generation: 1,
    sourceTaskId: new SystemIdGenerator().generate(),
    browserRecovered: true,
  };
  for (const key of platformProviderKeys) {
    const schema = platformCommandSchema(key);
    expect(schema.safeParse({ action: 'acquire', generation: 1 }).success).toBe(true);
    expect(schema.safeParse(resume).success).toBe(key === 'boss');
    expect(
      schema.safeParse({ action: 'acquire', generation: null, profileSearch: true, search })
        .success,
    ).toBe(false);
  }
});

it('共享连接回调只记录原始租约清理结果，不串入其他平台或已结束的任务', async () => {
  const original = vi.fn();
  const other = vi.fn();
  const late = await observePlatformWindows(original, () => {
    const report = platformWindowReporter();
    return observePlatformWindows(other, () => {
      report('failed');
      platformWindowReporter()('closed');
      return Promise.resolve(report);
    });
  });
  late('preserved');
  expect(original.mock.calls).toEqual([['failed']]);
  expect(other.mock.calls).toEqual([['closed']]);
});

it('平台任务包装入库异常时保留日志所需的原始 cause', async () => {
  const failure = new Error('fixture storage error');
  const handler = createPlatformTaskHandler('51job', {
    execute: vi.fn().mockRejectedValue(failure),
  });
  const result = handler.execute(
    {
      taskId: parseId(new SystemIdGenerator().generate(), 'Task'),
      signal: new AbortController().signal,
      clock: { now: () => utcInstant(1000) },
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      services: {},
    },
    { action: 'next', generation: 1 },
  );
  await expect(result).rejects.toHaveProperty('cause', failure);
});

it('正常 Worker 领取不套用手动重连策略', () => {
  const handler = createBossPlatformTaskHandler({ execute: vi.fn() });
  expect(handler.retryPayload).toBeUndefined();
  expect(handler.manualRetryPayload?.({ action: 'acquire', generation: 1 }, null)).toEqual({
    action: 'acquire',
    generation: 1,
    reconnect: true,
  });
});

assertExamples(['boss', 'zhilian', '51job', 'liepin'] as const)(
  '%s 的失败获取任务手动重试显式重连',
  (provider) => {
    const handler = createPlatformTaskHandler(provider, { execute: vi.fn() });
    expect(handler.manualRetryPayload?.({ action: 'acquire', generation: 1 }, null)).toEqual({
      action: 'acquire',
      generation: 1,
      reconnect: true,
    });
    expect(handler.manualRetryPayload?.({ action: 'next', generation: 1 }, null)).toEqual({
      action: 'next',
      generation: 1,
    });
  },
);
import {
  platformFailure,
  platformFailureMessage,
  platformProgressSchema,
} from '@jobhunter/recruitment/platform-application/platform-progress';

assertExamples([
  ['access_blocked', 'redirect_login'],
  ['access_blocked', 'redirect_challenge'],
  ['access_blocked', 'redirect_job'],
  ['parse_changed', 'list_main'],
  ['parse_changed', 'list_empty'],
  ['parse_changed', 'detail_schema_invalid'],
  ['parse_changed', 'detail_identity_mismatch'],
  ['parse_changed', 'detail_description_format'],
  ['session_unavailable', 'template_required'],
  ['session_unavailable', 'next_page_control_unavailable'],
  ['session_unavailable', 'job_link_unavailable'],
] as const)('固定平台诊断 %s／%s 不在任务进度中丢失', (category, reason) => {
  expect(platformFailure(new PlatformError(category, null, reason), false)).toMatchObject({
    category,
    reason,
  });
  expect(
    platformProgressSchema.shape.failure.safeParse({
      category,
      businessCode: null,
      reason,
    }).success,
  ).toBe(true);
});

it('动态上游重定向目标不进入任务进度', () => {
  expect(
    platformFailure(
      new PlatformError('access_blocked', null, 'https://private.example/token', {
        httpStatus: 302,
      }),
      false,
    ),
  ).toEqual({
    category: 'access_blocked',
    businessCode: null,
    reason: null,
    evidence: { httpStatus: 302 },
  });
});

assertExamples([
  ['detail_schema_invalid', '必要字段'],
  ['detail_identity_mismatch', '与列表不一致'],
  ['detail_description_format', '正文'],
] as const)('智联详情 %s 投影对应的固定诊断', (reason, message) => {
  const failure = platformFailure(new PlatformError('parse_changed', null, reason), false);
  expect(platformFailureMessage(failure)).toContain(message);
});

it('原始分页和身份对照通过白名单后可持久化，私有字段被拒绝', () => {
  const evidence = {
    httpStatus: 200,
    pageIndex: 3,
    rowCount: 42,
    rowIndex: 11,
    externalJobId: 'job:1234',
    previousInternalId: '4789',
    receivedInternalId: '4790',
  };
  const error = new PlatformError('parse_changed', null, 'list_identity_conflict', evidence);
  const failure = platformFailure(error, false);
  expect(platformProgressSchema.shape.failure.parse(failure)).toMatchObject({ evidence });
  const unsafe = { ...evidence, requestUrl: 'https://private.example/token' };
  expect(
    platformFailure(
      new PlatformError('parse_changed', null, 'list_identity_conflict', unsafe),
      false,
    ),
  ).not.toHaveProperty('evidence');
});

it('验证页与非 JSON 响应类型给出明确且不猜测正文的恢复提示', () => {
  const sms = platformFailure(
    new PlatformError('access_blocked', null, 'verification_required', {
      httpStatus: 302,
      verificationMethod: 'sms',
    }),
    false,
  );
  expect(platformProgressSchema.shape.failure.parse(sms)).toEqual(sms);
  expect(platformFailureMessage(sms)).toContain('短信验证');
  expect(platformFailureMessage({ ...sms, evidence: {} })).not.toContain('短信');
  expect(
    platformFailureMessage({
      category: 'access_blocked',
      businessCode: null,
      reason: 'verification_required',
    }),
  ).toContain('官网自行完成验证');
  expect(
    platformFailureMessage({
      category: 'parse_changed',
      businessCode: null,
      reason: 'content_type',
    }),
  ).toContain('未声明 JSON 响应类型');
});

/** 批次测试的可观察端口，用于验证请求和提交顺序。 */
interface BatchFixture {
  repository: Omit<PlatformRepository, 'recordProgress' | 'setStatus'> & {
    recordProgress: Mock<PlatformRepository['recordProgress']>;
    setStatus: Mock<PlatformRepository['setStatus']>;
  };
  session: {
    detailEvidence?: NonNullable<PlatformSession['detailEvidence']>;
    discardDetail?: NonNullable<PlatformSession['discardDetail']>;
    release?: NonNullable<PlatformSession['release']>;
    resume: Mock<NonNullable<PlatformSession['resume']>>;
    readNext: Mock<PlatformSession['readNext']>;
    readDetail: Mock<PlatformSession['readDetail']>;
    disconnect: Mock<PlatformSession['disconnect']>;
  };
  save: Mock<PlatformRepository['save']>;
  controller: AbortController;
  events: string[];
  detail: (id: string) => PlatformJobDetail;
  connect: () => Promise<PlatformResult>;
  next: () => Promise<PlatformResult>;
  resume: (sourceTaskId?: string, taskId?: string) => Promise<PlatformResult>;
  acquire: (expectedGeneration?: number, reconnect?: true) => Promise<PlatformResult>;
}

/** 模拟插件已保留当前详情的恢复上下文，业务码只用于诊断。 */
function recoverableDetail(code = 37): PlatformError {
  return new PlatformError('access_blocked', code, 'security_check', undefined, 'check_context');
}

/** 有界批次替身，不接触浏览器或真实平台。 */
function batchFixture(
  now: () => number = Date.now,
  batchesPerRun = 1,
  batchIntervalMs = 0,
  activation?: () => { enabled: boolean; epoch: number },
): BatchFixture {
  let generation = 0;
  let browserRecovered = false;
  const events: string[] = [];
  const detail = (id: string): PlatformJobDetail => ({
    externalJobId: id,
    externalCompanyId: 'company',
    title: '工程师',
    company: '测试公司',
    city: '上海',
    salary: '',
    experience: '',
    education: '',
    sourceUrl: `https://www.zhipin.com/job_detail/${id}.html`,
    description: '完整职位正文',
  });
  const save = vi.fn<PlatformRepository['save']>((value) => {
    events.push(`save:${value.externalJobId}`);
    return value.externalJobId;
  });
  const repository: BatchFixture['repository'] = {
    reset: () => ++generation,
    generation: () => generation,
    setStatus: vi.fn(),
    save,
    recordProgress: vi.fn(),
  };
  const session = {
    // 默认模拟官网尚未更新，显式恢复入口模拟用户确认后的新上下文。
    resume: vi.fn<NonNullable<PlatformSession['resume']>>(() => {
      if (browserRecovered) {
        browserRecovered = false;
        return Promise.resolve();
      }
      return Promise.reject(new PlatformError('session_unavailable', null, 'context_unchanged'));
    }),
    readNext: vi.fn<PlatformSession['readNext']>(() =>
      Promise.resolve({ candidates: ['1', '2', '3'].map(detail), hasMore: true }),
    ),
    readDetail: vi.fn<PlatformSession['readDetail']>((id: string) => {
      events.push(`detail:${id}`);
      return Promise.resolve(detail(id));
    }),
    disconnect: vi.fn(),
  };
  const service = new BossPlatformService(
    { connect: () => Promise.resolve(session) },
    repository,
    now,
    undefined,
    batchesPerRun,
    batchIntervalMs,
    activation,
  );
  const controller = new AbortController();
  const connect = (): Promise<PlatformResult> =>
    service.execute(
      { action: 'connect', portFile: '/fixture/DevToolsActivePort', targetId: 'test' },
      'task',
      controller.signal,
    );
  const next = (): Promise<PlatformResult> =>
    service.execute({ action: 'next', generation }, 'task', controller.signal);
  const resume = async (sourceTaskId = 'task', taskId = 'resume-task'): Promise<PlatformResult> => {
    browserRecovered = true;
    // 只有本次显式校验成功；后续再遇 37 时仍需另一个新上下文。
    try {
      return await service.execute(
        { action: 'resume', generation, sourceTaskId, browserRecovered: true },
        taskId,
        controller.signal,
      );
    } finally {
      browserRecovered = false;
    }
  };
  const acquire = (expectedGeneration = generation, reconnect?: true): Promise<PlatformResult> =>
    service.execute(
      { action: 'acquire', generation: expectedGeneration, ...(reconnect ? { reconnect } : {}) },
      'task',
      controller.signal,
    );
  return { repository, session, save, controller, events, detail, connect, next, resume, acquire };
}

assertExamples([10, 15] as const)('每轮 %i 批续采重排不漏项且容量耗尽重置', async (limit) => {
  const f = batchFixture();
  const pages: number[] = [];
  const service = new BossPlatformService(
    {
      connect: () => {
        const round = pages.push(0) - 1;
        let page = 0;
        return Promise.resolve({
          ...f.session,
          readNext: () => {
            pages[round] = ++page;
            const ids = round === 1 && page === 1 ? ['new', '1'] : [String(page)];
            return Promise.resolve({ candidates: ids.map(f.detail), hasMore: true });
          },
        });
      },
    },
    f.repository,
    Date.now,
    { plan: () => ({ profileVersionId: 'profile', keywords: ['开发'] }) },
    limit,
  );
  const run = (generation: number): Promise<PlatformResult> =>
    service.execute(
      { action: 'acquire', profileSearch: true, generation },
      'task',
      f.controller.signal,
    );
  expect((await run(0)).savedCount).toBe(limit);
  expect(await run(1)).toMatchObject({
    capacityReached: true,
    hasMore: true,
    savedCount: 20 - limit + 1,
    progress: { replayedBatches: limit },
  });
  expect(f.events).toContain('save:new');
  expect((await run(2)).savedCount).toBe(limit);
  expect(pages).toEqual([limit, 20, limit]);
});

it('跨批次相同公开编号但内部编号不同，去重前停止且不再发详情', async () => {
  const f = batchFixture();
  const service = new BossPlatformService(
    {
      connect: () =>
        Promise.resolve({
          ...f.session,
          detailEvidence: () => ({ internalId: String(f.session.readNext.mock.calls.length) }),
        }),
    },
    f.repository,
    Date.now,
    { plan: () => ({ profileVersionId: 'profile', keywords: ['开发'] }) },
    2,
  );
  await expect(
    service.execute(
      { action: 'acquire', profileSearch: true, generation: 0 },
      'task',
      f.controller.signal,
    ),
  ).rejects.toMatchObject({ reason: 'duplicate_identity' });
  expect(f.session.readDetail).toHaveBeenCalledTimes(3);
});

it('恢复前拒绝过期、改词、条件或代次变化的断点，重读时尊重提前结束的末页', async () => {
  const f = batchFixture();
  const plan = { profileVersionId: 'profile', keywords: ['开发', '测试'] };
  const source = '018f0000-0000-7000-8000-000000000911';
  const command = {
    action: 'acquire',
    generation: 0,
    reconnect: true,
    profileSearch: true,
    resumeFromTaskId: source,
  } as const;
  const checkpoint = {
    scopeHash: platformScopeHash(plan),
    batchOffset: 2,
    batchLimit: 3,
    completedBatches: 1,
    keywordBatches: [3, 1],
    startedAt: 1000,
  };
  let now = 1000 + 6 * 60 * 60_000;
  const connect = vi.fn(() => Promise.resolve(f.session));
  f.repository.readCheckpoint = (id) => (id === source ? checkpoint : null);
  const service = new BossPlatformService(
    { connect },
    f.repository,
    () => now,
    { plan: () => plan },
    3,
  );
  const resume = (): Promise<PlatformResult> =>
    service.execute(command, 'new-task', f.controller.signal);
  await expect(resume()).rejects.toMatchObject({ reason: 'resume_expired' });
  now -= 1;
  checkpoint.batchOffset = 19;
  checkpoint.keywordBatches = [20, 1];
  await expect(resume()).rejects.toMatchObject({ reason: 'resume_expired' });
  checkpoint.batchOffset = 2;
  checkpoint.keywordBatches = [3, 1];
  plan.keywords.reverse();
  await expect(resume()).rejects.toMatchObject({ reason: 'resume_expired' });
  plan.keywords.reverse();
  checkpoint.scopeHash = platformScopeHash({
    ...plan,
    filters: {
      blockedCompanies: ['甲公司'],
      excludedTitleTerms: [],
      recruitmentCategories: [],
      minMonthlySalary: null,
      maxMonthlySalary: null,
    },
  });
  await expect(resume()).rejects.toMatchObject({ reason: 'resume_expired' });
  checkpoint.scopeHash = platformScopeHash(plan);
  await expect(
    service.execute({ ...command, generation: 2 }, 'new-task', f.controller.signal),
  ).rejects.toMatchObject({ reason: 'resume_expired' });
  expect(connect).not.toHaveBeenCalled();
  f.session.readNext.mockResolvedValue({ candidates: [], hasMore: false });
  await expect(resume()).resolves.toMatchObject({
    hasMore: false,
    resumedFromTaskId: source,
    progress: { replayedBatches: 1, saved: 0 },
  });
  expect(f.session.readNext).toHaveBeenCalledTimes(2);
  expect(f.session.readDetail).not.toHaveBeenCalled();
});

it('断点命令限于显式重连的资料搜索，任务页普通重试不沿用历史引用', () => {
  const handler = createPlatformTaskHandler('liepin', { execute: vi.fn() });
  const base = { action: 'acquire', generation: 1, reconnect: true, profileSearch: true };
  const command = { ...base, resumeFromTaskId: '018f0000-0000-7000-8000-000000000911' };
  expect(handler.payloadSchema.parse(command)).toEqual(command);
  expect(handler.manualRetryPayload?.(command, null)).toEqual(base);
  for (const fields of [
    { reconnect: undefined },
    { profileSearch: undefined },
    { search },
    { targetId: 'test' },
  ])
    expect(() => handler.payloadSchema.parse({ ...command, ...fields })).toThrow();
});

it('请求统计按任务重置，包含失败发送和实际间隔，复用不虚增详情次数', async () => {
  let now = 10_000;
  const f = batchFixture(() => now);
  f.repository.reuseDetail = (candidate) => candidate.externalJobId === '1';
  f.session.readNext.mockImplementation(() => {
    recordPlatformRequest('list');
    return Promise.resolve({ candidates: [f.detail('1'), f.detail('2')], hasMore: true });
  });
  await f.connect();
  const first = await f.next();
  expect(first.progress?.requests).toEqual({ list: 1, detail: 0, navigation: 0 });
  f.session.readDetail.mockImplementationOnce(() => {
    now += 5100;
    recordPlatformRequest('detail');
    return Promise.reject(new PlatformError('access_blocked', null, 'verification_required'));
  });
  await expect(f.next()).rejects.toMatchObject({ reason: 'verification_required' });
  expect(f.repository.recordProgress.mock.calls.at(-1)?.[2]).toMatchObject({
    requests: { list: 1, detail: 1, navigation: 0, lastIntervalMs: 5100 },
    reused: 1,
    failure: { category: 'access_blocked', reason: 'verification_required' },
  });
  expect(f.session.readNext).toHaveBeenCalledTimes(2);
});

it('资料预筛先于详情和复用，全页排除仍释放候选并继续，下一页保留未知数据', async () => {
  const f = batchFixture();
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const discard = vi.fn();
  const reuse = vi.fn(() => false);
  f.session.discardDetail = discard;
  f.repository.reuseDetail = reuse;
  f.session.readNext
    .mockResolvedValueOnce({
      candidates: [
        { ...f.detail('1'), company: '甲公司' },
        { ...f.detail('2'), title: '销售' },
        { ...f.detail('3'), title: '社招研发' },
        { ...f.detail('4'), salary: '5-8K' },
      ],
      hasMore: true,
    })
    .mockResolvedValueOnce({ candidates: [{ ...f.detail('5'), city: '成都' }], hasMore: false });
  const service = new BossPlatformService(
    { connect: () => Promise.resolve(f.session) },
    f.repository,
    Date.now,
    {
      plan: () => ({
        profileVersionId: 'profile',
        keywords: ['工程师'],
        filters: {
          blockedCompanies: ['甲公司'],
          excludedTitleTerms: ['销售'],
          recruitmentCategories: ['campus'],
          minMonthlySalary: 10_000,
          maxMonthlySalary: null,
        },
      }),
    },
    2,
  );
  const result = await service.execute(
    { action: 'acquire', generation: 0, profileSearch: true },
    'task',
    f.controller.signal,
    logger,
  );
  const skipped = logger.info.mock.calls.filter(([event]) => event === 'platform.job.skipped');
  expect(skipped).toMatchObject(
    ['blocked_company', 'excluded_title', 'recruitment_category', 'salary'].map((reason, index) => [
      'platform.job.skipped',
      { stage: 'filter', reason, batchNumber: 1, position: index + 1 },
    ]),
  );
  expect(result.progress).toMatchObject({
    processed: 5,
    total: 5,
    saved: 1,
    filtered: 4,
    lastSkipReason: 'salary',
    filterCounts: { blocked_company: 1, excluded_title: 1, recruitment_category: 1, salary: 1 },
  });
  expect(discard.mock.calls).toEqual([['1'], ['2'], ['3'], ['4']]);
  expect(reuse).toHaveBeenCalledTimes(1);
  expect(f.events).toEqual(['detail:5', 'save:5']);
  expect(JSON.stringify(result.progress)).not.toContain('甲公司');
});

it('跨任务有效详情计为本轮观察并释放候选，同轮重复不再取证或访问', async () => {
  const f = batchFixture(() => 1000, 2);
  f.session.readNext
    .mockResolvedValueOnce({ candidates: [f.detail('1'), f.detail('2')], hasMore: true })
    .mockResolvedValueOnce({ candidates: [f.detail('1'), f.detail('3')], hasMore: false });
  const discard = vi.fn();
  f.session.discardDetail = discard;
  f.session.detailEvidence = (id) => (id === '3' ? { inline: true } : { internalId: id });
  const reuse = vi.fn<NonNullable<PlatformRepository['reuseDetail']>>(
    (_, evidence) => evidence.internalId === '1',
  );
  f.repository.reuseDetail = reuse;
  await expect(f.acquire()).resolves.toMatchObject({
    savedCount: 3,
    progress: { processed: 3, total: 3, saved: 3, reused: 1, failure: null },
  });
  expect(reuse).toHaveBeenCalledTimes(2);
  expect(discard.mock.calls).toEqual([['1'], ['1']]);
  expect(f.events).toEqual(['detail:2', 'save:2', 'detail:3', 'save:3']);
  expect(f.save.mock.calls[0]?.slice(4)).toEqual([f.detail('2'), { internalId: '2' }]);
});

it('单条详情强制重新读取，开始前清除旧证据', async () => {
  const f = batchFixture();
  const invalidated = vi.fn();
  f.repository.invalidateDetail = invalidated;
  const service = new BossPlatformService(
    { connect: () => Promise.resolve(f.session) },
    f.repository,
  );
  const signal = f.controller.signal;
  await service.execute({ action: 'connect' }, 'connect', signal);
  await service.execute({ action: 'detail', generation: 1, externalJobId: '1' }, 'single', signal);
  expect(invalidated).toHaveBeenCalledWith('1', 1, 'single', expect.any(Number));
  expect(invalidated).toHaveBeenCalledBefore(f.session.readDetail);
  expect(f.events).toEqual(['detail:1', 'save:1']);
});

assertExamples([true, false])('单轮逐批入库并在配置上限或末页结束，末页=%s', async (lastPage) => {
  const f = batchFixture(Date.now, lastPage ? 10 : 2);
  f.session.readNext
    .mockResolvedValueOnce({ candidates: [f.detail('1')], hasMore: true })
    .mockResolvedValueOnce({ candidates: [f.detail('1'), f.detail('2')], hasMore: !lastPage });
  await expect(f.acquire()).resolves.toMatchObject({
    hasMore: !lastPage,
    savedCount: 2,
    progress: { batchNumber: 2, processed: 2, total: 2 },
  });
  expect(f.session.readNext).toHaveBeenCalledTimes(2);
  expect(f.events).toEqual(['detail:1', 'save:1', 'detail:2', 'save:2']);
  expect(f.session.disconnect).toHaveBeenCalledOnce();
  expect(f.session.disconnect).toHaveBeenCalledAfter(f.save);
  expect(f.repository.setStatus).toHaveBeenLastCalledWith(1, 'disconnected', expect.any(Number));
});

it('扩展停用等待当前批次落库，随后释放会话并拒绝排队的采集', async () => {
  let enabled = true;
  const fixture = batchFixture(Date.now, 3, 0, () => ({ enabled, epoch: enabled ? 0 : 1 }));
  fixture.session.readDetail.mockImplementationOnce((id) => {
    enabled = false;
    return Promise.resolve(fixture.detail(id));
  });
  await expect(fixture.acquire()).resolves.toMatchObject({
    savedCount: 3,
    progress: { batchNumber: 1 },
  });
  expect(fixture.session.readNext).toHaveBeenCalledTimes(1);
  expect(fixture.session.disconnect).toHaveBeenCalledTimes(1);
  await expect(fixture.acquire()).rejects.toMatchObject({ reason: 'extension_disabled' });
});

it('批间等待可取消，保留已入库职位且不再翻页', async () => {
  const f = batchFixture(Date.now, 2, 5000);
  const run = f.acquire();
  await vi.waitFor(() => {
    expect(f.save).toHaveBeenCalledTimes(3);
  });
  f.controller.abort();
  await expect(run).rejects.toThrow();
  expect(f.session.readNext).toHaveBeenCalledTimes(1);
  expect(f.session.disconnect).toHaveBeenCalledOnce();
});

it('续批列表失败时保留前批累计进度并停止', async () => {
  const f = batchFixture(Date.now, 3);
  f.session.readNext
    .mockResolvedValueOnce({ candidates: [f.detail('1')], hasMore: true })
    .mockRejectedValueOnce(new PlatformError('rate_limited'));
  await expect(f.acquire()).rejects.toMatchObject({ category: 'rate_limited' });
  expect(f.session.readNext).toHaveBeenCalledTimes(2);
  expect(f.session.disconnect).toHaveBeenCalledOnce();
  expect(f.repository.setStatus).toHaveBeenLastCalledWith(1, 'rate_limited', expect.any(Number));
  expect(f.repository.recordProgress).toHaveBeenLastCalledWith(
    'task',
    1,
    expect.objectContaining({
      batchNumber: 2,
      stage: 'list',
      saved: 1,
      processed: 1,
    }),
    expect.any(Number),
  );
});

assertExamples([
  [new PlatformJobPaused(), { skippedPaused: 1, skipped: 0 }, undefined],
  [new PlatformCompanyIdentityUnavailable(), { skipped: 1 }, 1],
] as const)('跳过不可保存的单条详情并继续后续候选 %#', async (error, skipped, missing) => {
  const f = batchFixture();
  await f.connect();
  f.session.readDetail.mockImplementation((id) =>
    id === '2' ? Promise.reject(error) : Promise.resolve(f.detail(id)),
  );
  await expect(f.next()).resolves.toMatchObject({
    savedCount: 2,
    skippedMissingCompanyId: missing,
    progress: { stage: 'complete', processed: 3, saved: 2, failure: null, ...skipped },
  });
  expect(f.events).toEqual(['save:1', 'save:3']);
  expect(f.session.disconnect).not.toHaveBeenCalled();
});

it('隔离单条正文异常后继续翻页，单独记录失败响应及最近的稳定身份', async () => {
  const f = batchFixture(Date.now, 3);
  const write = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  f.session.readNext
    .mockResolvedValueOnce({ candidates: ['1', '2', '3'].map(f.detail), hasMore: true })
    .mockResolvedValueOnce({ candidates: ['4', '5'].map(f.detail), hasMore: false });
  f.session.readDetail.mockImplementation((id) => {
    recordPlatformRequest('detail');
    if (id === '2' || id === '4') {
      platformResponseText(new Response(), [Buffer.from('fixture-' + id)]);
      return Promise.reject(new PlatformJobParseError('detail_description_format'));
    }
    return Promise.resolve(f.detail(id));
  });
  const result = await withPlatformResponseDiagnostics(() => f.acquire(), write);
  expect(result.progress).toMatchObject({
    stage: 'complete',
    batchNumber: 2,
    processed: 5,
    total: 5,
    saved: 3,
    skipped: 0,
    skippedParse: { count: 2, externalJobId: '4', reason: 'detail_description_format' },
    failure: null,
  });
  expect(result.progress).not.toHaveProperty('currentExternalJobId');
  expect(result.progress).not.toHaveProperty('skippedPaused');
  expect(JSON.stringify(result.progress)).not.toContain('fixture-');
  expect(platformProgressSchema.parse(result.progress)).toEqual(result.progress);
  expect(f.events).toEqual(['save:1', 'save:3', 'save:5']);
  expect(write.mock.calls).toEqual([
    [{ status: 200, body: 'fixture-2', stage: 'detail', batchNumber: 1, requestNumber: 2 }],
    [{ status: 200, body: 'fixture-4', stage: 'detail', batchNumber: 2, requestNumber: 4 }],
  ]);
});

it('每批仅上报本批增量，聚合并行任务时不串入搜索词或其他平台的耗时', async () => {
  const run = async (id: string, queueMs: number): Promise<void> => {
    const f = batchFixture();
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    let page = 0;
    f.session.readNext.mockImplementation(async () => {
      recordPlatformRequest('list');
      await Promise.resolve();
      recordPlatformTiming('queueMs', queueMs);
      page++;
      const ids = page === 1 ? ['1', '2'] : ['2', '3'];
      return { candidates: ids.map(f.detail), hasMore: page === 1, receivedCount: 3 };
    });
    f.session.readDetail.mockImplementation((job) => {
      recordPlatformRequest('detail');
      recordPlatformCacheMiss('expired');
      if (job === '1')
        return Promise.reject(new PlatformJobParseError('detail_description_format'));
      return Promise.resolve(f.detail(job));
    });
    const service = new BossPlatformService(
      { connect: () => Promise.resolve(f.session) },
      f.repository,
      Date.now,
      { plan: () => ({ profileVersionId: 'private-profile', keywords: ['秘密搜索词'] }) },
      2,
    );
    await service.execute(
      { action: 'acquire', generation: 0, profileSearch: true },
      id,
      f.controller.signal,
      logger,
    );
    const summaries = logger.info.mock.calls.filter(([event]) => event !== 'platform.job.skipped');
    expect(summaries).toMatchObject([
      ['platform.sync.started', { taskId: id, mode: 'browser', batchLimit: 2 }],
      [
        'platform.batch.completed',
        { metrics: { received: 3, duplicates: 1, processed: 2, saved: 1, parseSkipped: 1 } },
      ],
      [
        'platform.batch.completed',
        { metrics: { received: 3, duplicates: 2, processed: 1, saved: 1, parseSkipped: 0 } },
      ],
      [
        'platform.sync.finished',
        {
          outcome: 'succeeded',
          requestNumber: 5,
          metrics: { saved: 2, timings: { queueMs: queueMs * 2 }, cacheMisses: { expired: 3 } },
        },
      ],
    ]);
    expect(logger.warn.mock.calls).toMatchObject([
      [
        'platform.job.skipped',
        {
          taskId: id,
          requestNumber: 2,
          batchNumber: 1,
          position: 1,
          stage: 'detail',
          reason: 'detail_description_format',
          job: { externalJobId: '1', detailUrl: 'https://www.zhipin.com/job_detail/1.html' },
        },
      ],
    ]);
    expect(
      logger.info.mock.calls.filter(([event]) => event === 'platform.job.skipped'),
    ).toMatchObject([
      [
        'platform.job.skipped',
        {
          taskId: id,
          batchNumber: 2,
          position: 1,
          reason: 'duplicate',
          job: { externalJobId: '2' },
        },
      ],
    ]);
    expect(JSON.stringify(summaries)).not.toMatch(/秘密|private|zhipin/);
    expect(JSON.stringify(logger.info.mock.calls)).not.toMatch(/秘密|private|完整职位正文/);
  };
  await Promise.all([run('first', 7), run('second', 59)]);
});

it('多词替换缺公司编号的候选后，重复项和详情跳过分别指向原词及原始行号', async () => {
  const f = batchFixture();
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const job = (id: string): PlatformJobDetail => ({
    ...f.detail(id),
    externalJobId: 'job:' + id,
    sourceUrl: `https://www.liepin.com/job/${id}.shtml`,
  });
  const service = new BossPlatformService(
    {
      connect: ({ search }) => {
        const first = search?.keyword === '甲词';
        return Promise.resolve({
          ...f.session,
          readNext: (_, observe) => {
            const candidates = first
              ? [job('1'), { ...job('2'), externalCompanyId: '' }]
              : [job('1'), job('3'), job('2')];
            for (const [index, item] of candidates.entries()) observe?.(item, index + 1);
            return Promise.resolve({ candidates, hasMore: false });
          },
        });
      },
    },
    f.repository,
    Date.now,
    { plan: () => ({ profileVersionId: 'profile', keywords: ['甲词', '乙词'] }) },
    1,
    0,
    undefined,
    'liepin',
  );
  f.session.readDetail.mockImplementation((id) => {
    if (id === 'job:2') return Promise.reject(new PlatformJobPaused());
    if (id === 'job:3') return Promise.reject(new PlatformCompanyIdentityUnavailable());
    return Promise.resolve(job('1'));
  });
  const result = await service.execute(
    { action: 'acquire', generation: 0, profileSearch: true },
    'multi',
    f.controller.signal,
    logger,
  );
  expect(result.progress).toMatchObject({ saved: 1, skipped: 1, skippedPaused: 1 });
  expect(f.session.readDetail).toHaveBeenCalledTimes(3);
  const skipped = [...logger.info.mock.calls, ...logger.warn.mock.calls].filter(
    ([event]) => event === 'platform.job.skipped',
  );
  expect(skipped.map(([, fields]): unknown => fields)).toMatchObject([
    { reason: 'duplicate', keywordNumber: 2, position: 1, job: { externalJobId: 'job:1' } },
    { reason: 'duplicate', keywordNumber: 1, position: 2, job: { externalJobId: 'job:2' } },
    {
      reason: 'job_paused',
      keywordNumber: 2,
      position: 3,
      job: { externalJobId: 'job:2', detailUrl: 'https://www.liepin.com/job/2.shtml' },
    },
    {
      reason: 'detail_company_identity_unavailable',
      keywordNumber: 2,
      position: 2,
      job: { externalJobId: 'job:3', detailUrl: 'https://www.liepin.com/job/3.shtml' },
    },
  ]);
  expect(JSON.stringify(skipped)).not.toMatch(/甲词|乙词|完整职位正文/);
  expect(JSON.stringify(result)).not.toMatch(/keywordNumber|position|detailUrl/);
});

it('整页身份冲突不误报先前的跳过项，日志写入失败不影响后续正常条目', async () => {
  for (const failed of [true, false]) {
    const f = batchFixture();
    const logger = {
      info: vi.fn((event: string) => {
        if (event === 'platform.job.skipped') throw new Error('log unavailable');
      }),
      warn: vi.fn(),
      error: vi.fn(),
    };
    const service = new BossPlatformService(
      { connect: () => Promise.resolve(f.session) },
      f.repository,
    );
    f.session.readNext.mockImplementation((_, observe) => {
      observe?.(f.detail('anonymous'), 1, 'missing_company');
      if (failed) return Promise.reject(new PlatformError('parse_changed'));
      const candidate = f.detail('2');
      observe?.(candidate, 2);
      return Promise.resolve({
        candidates: [candidate],
        skippedMissingCompanyId: 1,
        hasMore: false,
      });
    });
    const result = service.execute(
      { action: 'acquire', generation: 0 },
      'task',
      f.controller.signal,
      logger,
    );
    if (failed) await expect(result).rejects.toMatchObject({ category: 'parse_changed' });
    else await expect(result).resolves.toMatchObject({ savedCount: 1, skippedMissingCompanyId: 1 });
    const skipped = logger.info.mock.calls.filter(([event]) => event === 'platform.job.skipped');
    expect(skipped).toHaveLength(failed ? 0 : 1);
    expect(f.save).toHaveBeenCalledTimes(failed ? 0 : 1);
  }
});

it('末项跳过日志期间取消不推进批次或宣告成功', async () => {
  const f = batchFixture();
  f.session.readNext.mockResolvedValue({ candidates: [f.detail('1')], hasMore: false });
  f.session.readDetail.mockRejectedValue(new PlatformJobPaused());
  const logger = {
    info: vi.fn(),
    warn: vi.fn((event: string) => {
      if (event === 'platform.job.skipped') f.controller.abort();
    }),
    error: vi.fn(),
  };
  const service = new BossPlatformService(
    { connect: () => Promise.resolve(f.session) },
    f.repository,
  );
  await expect(
    service.execute({ action: 'acquire', generation: 0 }, 'task', f.controller.signal, logger),
  ).rejects.toThrow();
  expect(logger.info.mock.calls.map(([event]) => String(event))).not.toContain(
    'platform.batch.completed',
  );
});

it('恢复任务沿用原始序号，不重复记录此前已处理的匿名卡片', async () => {
  const f = batchFixture();
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const service = new BossPlatformService(
    { connect: () => Promise.resolve(f.session) },
    f.repository,
  );
  const signal = f.controller.signal;
  f.session.readNext.mockImplementation((_, observe) => {
    const candidates = [f.detail('1'), f.detail('3')] as const;
    observe?.(candidates[0], 1);
    observe?.(f.detail('2'), 2, 'missing_company');
    observe?.(candidates[1], 3);
    return Promise.resolve({ candidates, skippedMissingCompanyId: 1, hasMore: false });
  });
  f.session.readDetail
    .mockResolvedValueOnce(f.detail('1'))
    .mockRejectedValueOnce(recoverableDetail())
    .mockRejectedValueOnce(new PlatformJobParseError('detail_description_format'));
  await service.execute({ action: 'connect' }, 'connect', signal);
  await expect(
    service.execute({ action: 'next', generation: 1 }, 'first', signal, logger),
  ).rejects.toThrow();
  f.session.resume.mockResolvedValue(undefined);
  await service.execute(
    { action: 'resume', generation: 1, sourceTaskId: 'first', browserRecovered: true },
    'retry',
    signal,
    logger,
  );
  expect(f.session.readNext).toHaveBeenCalledTimes(1);
  expect(
    [...logger.info.mock.calls, ...logger.warn.mock.calls].filter(
      ([event]) => event === 'platform.job.skipped',
    ),
  ).toMatchObject([
    ['platform.job.skipped', { taskId: 'first', position: 2, job: { externalJobId: '2' } }],
    ['platform.job.skipped', { taskId: 'retry', position: 3, job: { externalJobId: '3' } }],
  ]);
});

it('日志经过真实线程通道、宿主和查询脱敏后，批次耗时及终态仍完整', async () => {
  const records: Record<string, unknown>[] = [];
  const sink = createSafeLogger({
    context: { component: 'task-thread', hostRunId: 'host' },
    format: 'json',
    stderr: { write: (line) => records.push(JSON.parse(line) as Record<string, unknown>) },
  });
  const channel = createThreadLogChannel(sink);
  const worker = createThreadLogger(channel.port, 'info');
  const logger = worker.child({ taskType: 'platform.boss', attempt: 1, parentTaskId: null });
  const f = batchFixture();
  const service = new BossPlatformService(
    { connect: () => Promise.resolve(f.session) },
    f.repository,
  );
  f.session.readNext.mockImplementation((_, observe) => {
    recordPlatformRequest('list');
    recordPlatformTiming('queueMs', 7);
    recordPlatformTiming('networkMs', 52);
    recordPlatformTiming('parseMs', 4);
    recordPlatformCacheMiss('expired');
    // 1、连续排除超过线程在途上限的条目，核对逐条字段和宿主接收情况。
    for (let id = 1; id <= 200; id++) {
      const row = f.detail(String(id));
      const job = {
        ...row,
        title: '工程师 13800138000',
        company: '某匿名公司',
        sourceUrl: row.sourceUrl + '?securityId=hidden#secret',
        securityId: 'private-value',
      };
      observe?.(job, id, 'missing_company');
    }
    return Promise.resolve({
      candidates: [f.detail('201')],
      skippedMissingCompanyId: 200,
      hasMore: true,
    });
  });
  try {
    await service.execute(
      { action: 'acquire', generation: 0 },
      'task',
      f.controller.signal,
      logger,
    );
  } finally {
    await worker.close();
    channel.close();
    await sink.close();
  }
  const skipped = records.filter((row) => row.event === 'platform.job.skipped');
  expect(skipped).toHaveLength(200);
  expect(skipped.map((row) => row.position)).toEqual(Array.from({ length: 200 }, (_, i) => i + 1));
  expect(redactLogValue(skipped[199])).toMatchObject({
    provider: 'boss',
    taskId: 'task',
    reason: 'missing_company',
    stage: 'list',
    batchNumber: 1,
    page: 1,
    position: 200,
    job: {
      externalJobId: '200',
      title: '工程师 [REDACTED_PHONE]',
      company: '某匿名公司',
      detailUrl: 'https://www.zhipin.com/job_detail/200.html',
    },
  });
  expect(JSON.stringify(skipped)).not.toMatch(
    /truncated|secret|13800138000|securityId|hidden|private-value|完整职位正文/,
  );
  for (const event of ['platform.batch.completed', 'platform.sync.finished']) {
    const written = redactLogValue(records.find((row) => row.event === event));
    expect(written).not.toHaveProperty('truncated');
    expect(written).toMatchObject({
      taskId: 'task',
      requestNumber: 1,
      metrics: {
        saved: 1,
        timings: { queueMs: 7, networkMs: 52, parseMs: 4 },
        cacheMisses: { expired: 1 },
      },
      ...(event === 'platform.batch.completed' ? { hasMore: true } : { outcome: 'succeeded' }),
    });
  }
});

const interruptions = ['verification', 'rate', 'cancel'] as const;
assertExamples(interruptions)('中断原因与终态仅各记录一次 %s', async (mode) => {
  const f = batchFixture();
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  f.session.readNext.mockImplementation(() => {
    recordPlatformRequest('list');
    if (mode === 'cancel') f.controller.abort();
    return Promise.reject(
      mode === 'rate'
        ? new PlatformError('rate_limited', null, 'rate_limited', { httpStatus: 429 })
        : new PlatformError('access_blocked', 37, 'verification_required'),
    );
  });
  const service = new BossPlatformService(
    { connect: () => Promise.resolve(f.session) },
    f.repository,
  );
  await expect(
    service.execute({ action: 'acquire', generation: 0 }, 'task', f.controller.signal, logger),
  ).rejects.toBeInstanceOf(PlatformError);
  const expected = {
    verification: ['platform.verification.required', 'platform.request.failed'],
    rate: ['platform.rate_limited', 'platform.request.failed'],
    cancel: ['platform.sync.interrupted'],
  };
  expect(logger.warn.mock.calls.map(([event]) => String(event))).toEqual(expected[mode]);
  expect(logger.info.mock.calls).toMatchObject([
    ['platform.sync.started', {}],
    [
      'platform.sync.finished',
      { outcome: mode === 'cancel' ? 'cancelled' : 'failed', requestNumber: 1 },
    ],
  ]);
});

it('保存失败不将成功的详情正文写入失败日志', async () => {
  const f = batchFixture();
  const write = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  f.session.readDetail.mockImplementation((id) => {
    platformResponseText(new Response(), [Buffer.from('valid response')]);
    return Promise.resolve(f.detail(id));
  });
  const failure = new Error('save failed');
  f.save.mockImplementation(() => {
    throw failure;
  });
  await expect(withPlatformResponseDiagnostics(() => f.acquire(), write)).rejects.toBe(failure);
  expect(write).not.toHaveBeenCalled();
});

it('隔离过正文异常后仍须停止身份冲突，不能误用上一条的响应', async () => {
  const f = batchFixture();
  const write = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  f.session.readDetail
    .mockImplementationOnce(() => {
      platformResponseText(new Response(), [Buffer.from('invalid description')]);
      return Promise.reject(new PlatformJobParseError('detail_description_format'));
    })
    .mockRejectedValueOnce(new PlatformError('parse_changed', null, 'detail_identity_mismatch'));
  await expect(withPlatformResponseDiagnostics(() => f.acquire(), write)).rejects.toMatchObject({
    reason: 'detail_identity_mismatch',
  });
  expect(f.repository.recordProgress.mock.lastCall?.[2]).toMatchObject({
    currentExternalJobId: '2',
    processed: 1,
    skippedParse: { count: 1, externalJobId: '1' },
    failure: { category: 'parse_changed', reason: 'detail_identity_mismatch' },
  });
  expect(write).toHaveBeenCalledOnce();
  expect(f.session.readDetail).toHaveBeenCalledTimes(2);
  expect(f.save).not.toHaveBeenCalled();
});

it('旧失败任务手动重试不能关闭后续健康代次', async () => {
  const fixture = batchFixture();
  await fixture.connect();
  await fixture.connect();
  fixture.session.disconnect.mockClear();
  await expect(fixture.acquire(1, true)).rejects.toMatchObject({
    category: 'session_unavailable',
  });
  expect(fixture.session.disconnect).not.toHaveBeenCalled();
  expect(fixture.repository.generation()).toBe(2);
  await expect(fixture.next()).resolves.toMatchObject({ status: 'available' });
});

it('持久代次已被其他连接替换时拒绝旧重试', async () => {
  const fixture = batchFixture();
  await fixture.connect();
  fixture.repository.reset(Date.now());
  fixture.session.disconnect.mockClear();
  await expect(fixture.acquire(1, true)).rejects.toMatchObject({
    category: 'session_unavailable',
  });
  expect(fixture.session.disconnect).not.toHaveBeenCalled();
});

it('当前代次失败后显式重连获取，不沿用冻结会话', async () => {
  const fixture = batchFixture();
  await fixture.connect();
  fixture.session.readNext.mockRejectedValueOnce(new PlatformError('parse_changed'));
  await expect(fixture.acquire()).rejects.toMatchObject({ category: 'parse_changed' });
  await expect(fixture.acquire(1, true)).resolves.toMatchObject({
    generation: 2,
    status: 'available',
  });
  expect(fixture.session.disconnect).toHaveBeenCalled();
  expect(fixture.session.readNext).toHaveBeenCalledTimes(2);
});

it('上下文观察回调保留当前任务进度，更新后才同任务继续', async () => {
  const f = batchFixture();
  await f.connect();
  f.session.readDetail.mockRejectedValueOnce(recoverableDetail(901));
  f.session.resume.mockImplementation((_signal, options) => {
    expect(options?.waitForChange).toBe(true);
    options?.onContextCheck?.('unchanged');
    expect(f.repository.recordProgress.mock.lastCall?.[2]).toMatchObject({
      stage: 'detail',
      resumeCount: 0,
      recovery: { state: 'waiting_context', checks: 1 },
    });
    expect(f.session.readDetail).toHaveBeenCalledTimes(1);
    expect(f.save).not.toHaveBeenCalled();
    options?.onContextCheck?.('updated');
    return Promise.resolve();
  });
  await expect(f.next()).resolves.toMatchObject({
    savedCount: 3,
    progress: {
      resumeCount: 1,
      recovery: { state: 'resumed', checks: 2 },
    },
  });
  expect(f.session.readNext).toHaveBeenCalledTimes(1);
});

assertExamples(['context_unchanged', 'resume_expired', 'auth_binding_changed'])(
  '恢复 %s 保留原始脱敏请求摘要',
  async (reason) => {
    const f = batchFixture();
    await f.connect();
    const original = recoverableDetail();
    original.message +=
      ' [boss:http:detail;request=6;priorCode0=5;check=seed+name+ts;browserState=unknown]';
    f.session.readDetail.mockRejectedValueOnce(original);
    f.session.resume.mockRejectedValueOnce(new PlatformError('session_unavailable', null, reason));
    await expect(f.next()).rejects.toMatchObject({
      message: `${original.message} [recovery=${reason}]`,
    });
  },
);

it('明确验证即使附带恢复上下文也不会自动恢复或发出下一条请求', async () => {
  const f = batchFixture();
  await f.connect();
  f.session.readDetail.mockRejectedValueOnce(
    new PlatformError('access_blocked', 37, 'verification_required', undefined, 'check_context'),
  );
  await expect(f.next()).rejects.toMatchObject({ reason: 'verification_required' });
  expect(f.session.resume).not.toHaveBeenCalled();
  expect(f.session.readDetail).toHaveBeenCalledTimes(1);
});

it('仅调试模式可复核非验证上下文并同任务续跑，不重抓已提交职位', async () => {
  const f = batchFixture();
  await f.connect();
  f.session.resume.mockResolvedValue(undefined);
  let blocked = false;
  f.session.readDetail.mockImplementation((id) => {
    if (id === '2' && !blocked) {
      blocked = true;
      return Promise.reject(recoverableDetail());
    }
    return Promise.resolve(f.detail(id));
  });
  await expect(f.next()).resolves.toMatchObject({ savedCount: 3, progress: { resumeCount: 1 } });
  expect(f.session.readDetail.mock.calls.map(([id]) => id)).toEqual(['1', '2', '2', '3']);
  expect(f.save.mock.calls.map(([job]) => job.externalJobId)).toEqual(['1', '2', '3']);
  expect(f.session.readNext).toHaveBeenCalledTimes(1);
  expect(f.session.resume).toHaveBeenCalledTimes(1);
  expect(f.session.disconnect).not.toHaveBeenCalled();
});

assertExamples(['context_unchanged', 'context_read_failed', 'auth_binding_changed'])(
  '上下文检查 %s 不重新请求职位，诊断保留具体原因',
  async (reason) => {
    const f = batchFixture();
    await f.connect();
    f.session.readDetail.mockRejectedValue(recoverableDetail());
    f.session.resume.mockRejectedValue(new PlatformError('session_unavailable', null, reason));
    await expect(f.next()).rejects.toMatchObject({
      reason,
      businessCode: reason === 'context_unchanged' ? 37 : null,
    });
    expect(f.session.readDetail).toHaveBeenCalledTimes(1);
    expect(f.session.resume).toHaveBeenCalledTimes(1);
    expect(f.save).not.toHaveBeenCalled();
  },
);

it('自动恢复最多五次，额度耗尽不再检查或请求，保留累计次数', async () => {
  const f = batchFixture();
  await f.connect();
  f.session.readDetail.mockRejectedValue(recoverableDetail());
  f.session.resume.mockResolvedValue(undefined);
  await expect(f.next()).rejects.toMatchObject({ businessCode: 37 });
  expect(f.session.resume).toHaveBeenCalledTimes(5);
  expect(f.session.readDetail).toHaveBeenCalledTimes(6);
  expect(f.repository.recordProgress.mock.calls.at(-1)?.[2]).toMatchObject({ resumeCount: 5 });
  await expect(f.resume()).rejects.toThrow();
  expect(f.session.resume).toHaveBeenCalledTimes(5);
});

it('跨候选累计恢复次数，不因当前详情成功而重置预算', async () => {
  const f = batchFixture();
  await f.connect();
  const attempts = new Map<string, number>();
  f.session.resume.mockResolvedValue(undefined);
  f.session.readDetail.mockImplementation((id) => {
    const count = (attempts.get(id) ?? 0) + 1;
    attempts.set(id, count);
    // 1、每条详情前两次失败，使第三条触及跨候选共享的五次额度。
    return count <= 2 ? Promise.reject(recoverableDetail()) : Promise.resolve(f.detail(id));
  });
  await expect(f.next()).rejects.toMatchObject({ businessCode: 37 });
  expect(f.session.resume).toHaveBeenCalledTimes(5);
  expect(f.save).toHaveBeenCalledTimes(2);
  expect([...attempts.entries()]).toEqual([
    ['1', 3],
    ['2', 3],
    ['3', 2],
  ]);
  expect(f.repository.recordProgress.mock.calls.at(-1)?.[2]).toMatchObject({
    resumeCount: 5,
    saved: 2,
    currentExternalJobId: '3',
  });
});

it('自动与显式恢复共享五次预算，未更新检查不占额度', async () => {
  const f = batchFixture();
  await f.connect();
  f.session.readDetail.mockRejectedValue(recoverableDetail());
  f.session.resume
    .mockResolvedValue(undefined)
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new PlatformError('session_unavailable', null, 'context_unchanged'));
  await expect(f.next()).rejects.toMatchObject({ reason: 'context_unchanged', businessCode: 37 });
  await expect(f.resume()).rejects.toMatchObject({ businessCode: 37 });
  expect(f.session.resume).toHaveBeenCalledTimes(6);
  expect(f.session.readDetail).toHaveBeenCalledTimes(6);
  expect(f.repository.recordProgress.mock.calls.at(-1)?.[2]).toMatchObject({ resumeCount: 5 });
});

assertExamples(['cancelled', 'generation_changed', 'expired'] as const)(
  '上下文校验过程中 %s 时禁止自动续跑',
  async (mode) => {
    let now = 1000;
    const f = batchFixture(() => now);
    await f.connect();
    f.session.readDetail.mockRejectedValue(recoverableDetail());
    f.session.resume.mockImplementation(() => {
      if (mode === 'cancelled') f.controller.abort();
      else if (mode === 'generation_changed') f.repository.reset(now);
      else now += 600_000;
      return Promise.resolve();
    });
    await expect(f.next()).rejects.toThrow();
    expect(f.session.readDetail).toHaveBeenCalledTimes(1);
    expect(f.save).not.toHaveBeenCalled();
  },
);

assertExamples(['network_error', 'parse_changed', 'access_blocked'] as const)(
  '插件未标记的 %s 不触发自动或手动恢复',
  async (category) => {
    const f = batchFixture();
    await f.connect();
    f.session.readDetail.mockRejectedValue(new PlatformError(category, 37));
    await expect(f.next()).rejects.toMatchObject({ category });
    await expect(f.resume()).rejects.toMatchObject({ category: 'session_unavailable' });
    expect(f.session.resume).not.toHaveBeenCalled();
  },
);

it('平台详情 302 保留已提交职位与固定重定向原因且不自动重试', async () => {
  const fixture = batchFixture();
  await fixture.connect();
  fixture.session.readDetail.mockImplementation((id) =>
    id === '3'
      ? Promise.reject(
          new PlatformError('access_blocked', null, 'redirect_job', { httpStatus: 302 }),
        )
      : Promise.resolve(fixture.detail(id)),
  );
  await expect(fixture.next()).rejects.toMatchObject({ evidence: { httpStatus: 302 } });
  expect(fixture.save).toHaveBeenCalledTimes(2);
  expect(fixture.session.readDetail).toHaveBeenCalledTimes(3);
  expect(fixture.repository.recordProgress.mock.calls.at(-1)?.[2]).toMatchObject({
    saved: 2,
    failure: {
      category: 'access_blocked',
      businessCode: null,
      reason: 'redirect_job',
      evidence: { httpStatus: 302 },
    },
  });
});

it('列表 37 不触发详情恢复路径', async () => {
  const f = batchFixture();
  await f.connect();
  f.session.readNext.mockRejectedValue(new PlatformError('access_blocked', 37));
  await expect(f.next()).rejects.toMatchObject({ businessCode: 37 });
  expect(f.session.resume).not.toHaveBeenCalled();
  expect(f.session.readDetail).not.toHaveBeenCalled();
});

it('日常获取结束等待页面释放，下一轮使用新的页面代次', async () => {
  const fixture = batchFixture();
  const cleanup = Promise.withResolvers<undefined>();
  const release = vi.fn(() => cleanup.promise);
  fixture.session.release = release;
  const first = fixture.acquire();
  await vi.waitFor(() => {
    expect(release).toHaveBeenCalledOnce();
  });
  await expect(fixture.acquire()).rejects.toMatchObject({ category: 'session_unavailable' });
  cleanup.resolve(undefined);
  await expect(first).resolves.toMatchObject({ savedCount: 3, generation: 1 });
  await expect(fixture.acquire()).resolves.toMatchObject({ savedCount: 3, generation: 2 });
  expect(release).toHaveBeenCalledTimes(2);
  expect(fixture.session.disconnect).not.toHaveBeenCalled();
  expect(fixture.session.readNext).toHaveBeenCalledTimes(2);
  expect(fixture.repository.generation()).toBe(2);
});

it('日常获取拒绝旧代次，37 冻结后不能通过自动连接重置工作集', async () => {
  const fixture = batchFixture();
  await fixture.connect();
  await expect(fixture.acquire(99)).rejects.toBeInstanceOf(PlatformError);
  expect(fixture.session.readNext).not.toHaveBeenCalled();
  const failure = recoverableDetail();
  const release = vi.fn<NonNullable<PlatformSession['release']>>().mockResolvedValue(undefined);
  fixture.session.release = release;
  fixture.session.readDetail.mockRejectedValueOnce(failure);
  await expect(fixture.acquire()).rejects.toBe(failure);
  await expect(fixture.acquire()).rejects.toBeInstanceOf(PlatformError);
  expect(fixture.session.readNext).toHaveBeenCalledTimes(1);
  expect(fixture.session.resume).not.toHaveBeenCalled();
  expect(release.mock.calls[0]?.[0]).toBe(failure);
  expect(release).toHaveBeenCalledOnce();
  expect(fixture.session.disconnect).not.toHaveBeenCalled();
  expect(fixture.repository.generation()).toBe(1);
});

it('显式重试可替换冻结会话及过期代次，普通获取仍拒绝', async () => {
  // 1、模拟第二次列表等待失败，避免用安全验证自动化来恢复。
  const fixture = batchFixture();
  await fixture.acquire();
  fixture.session.readNext.mockRejectedValueOnce(
    new PlatformError('session_unavailable', null, 'list_response_timeout'),
  );
  await expect(fixture.acquire()).rejects.toBeInstanceOf(PlatformError);
  await expect(fixture.acquire()).rejects.toBeInstanceOf(PlatformError);
  // 2、用户显式重试创建新连接但仍以相同任务身份记录结果。
  await expect(fixture.acquire(99, true)).resolves.toMatchObject({ savedCount: 3, generation: 3 });
  expect(fixture.session.disconnect).toHaveBeenCalledTimes(3);
});

it('首页 HTTP 查询传入连接且活动批次拒绝悄悄替换查询', async () => {
  const fixture = batchFixture();
  const provider = { connect: vi.fn().mockResolvedValue(fixture.session) };
  const service = new BossPlatformService(provider, fixture.repository);
  const signal = new AbortController().signal;
  const search = { keyword: '研发', city: '' };
  await service.execute({ action: 'acquire', generation: 0, search }, 'home', signal);
  expect(provider.connect).toHaveBeenCalledWith({ action: 'connect', search }, signal);
  // 任务结束会释放窗口，显式调试连接则在断开前仍拒绝切换查询。
  expect(fixture.session.disconnect).toHaveBeenCalledOnce();
  await service.execute({ action: 'connect', search }, 'manual', signal);
  await expect(
    service.execute(
      { action: 'acquire', generation: fixture.repository.generation(), search },
      'changed',
      signal,
    ),
  ).rejects.toMatchObject({ category: 'session_unavailable' });
  expect(provider.connect).toHaveBeenCalledTimes(2);
  expect(
    bossCommandSchema.safeParse({ action: 'connect', search: { ...search, at: 'private' } })
      .success,
  ).toBe(false);
  expect(
    bossCommandSchema.safeParse({ action: 'connect', search: { ...search, keyword: ' ' } }).success,
  ).toBe(false);
  service.close();
});

it('页面歧义先返回选择结果，确认后才读取一批；连接异常不发列表请求', async () => {
  const fixture = batchFixture();
  const provider = {
    connect: vi
      .fn()
      .mockRejectedValueOnce(
        new PlatformTargetSelectionRequired([
          { id: 'first', label: 'BOSS 推荐页 · 第 1 个页面' },
          { id: 'second', label: 'BOSS 推荐页 · 第 2 个页面' },
        ]),
      )
      .mockResolvedValue(fixture.session),
  };
  const service = new BossPlatformService(provider, fixture.repository);
  const signal = new AbortController().signal;
  await expect(
    service.execute({ action: 'acquire', generation: 0 }, 'choose', signal),
  ).resolves.toMatchObject({
    status: 'selection_required',
    targets: [{ id: 'first' }, { id: 'second' }],
  });
  expect(fixture.session.readNext).not.toHaveBeenCalled();
  const generation = fixture.repository.generation();
  await expect(
    service.execute({ action: 'acquire', generation, targetId: 'second' }, 'fetch', signal),
  ).resolves.toMatchObject({ savedCount: 3 });
  expect(provider.connect).toHaveBeenLastCalledWith(
    { action: 'connect', targetId: 'second' },
    signal,
  );
  service.close();
  provider.connect.mockRejectedValueOnce(
    new PlatformError('session_unavailable', null, 'browser_not_found'),
  );
  await expect(
    service.execute(
      { action: 'acquire', generation: fixture.repository.generation() },
      'missing',
      signal,
    ),
  ).rejects.toMatchObject({ reason: 'browser_not_found' });
  expect(fixture.session.readNext).toHaveBeenCalledTimes(1);
});

it('显式恢复只处理未提交候选，原列表和已保存详情不再请求', async () => {
  const fixture = batchFixture();
  await fixture.connect();
  fixture.session.readDetail.mockImplementation((id) =>
    id === '2' ? Promise.reject(recoverableDetail()) : Promise.resolve(fixture.detail(id)),
  );
  await expect(fixture.next()).rejects.toMatchObject({ businessCode: 37 });
  fixture.session.resume.mockRejectedValueOnce(
    new PlatformError('session_unavailable', null, 'context_unchanged'),
  );
  await expect(fixture.resume()).rejects.toMatchObject({ reason: 'context_unchanged' });
  expect(fixture.session.readDetail).toHaveBeenCalledTimes(2);
  fixture.session.readDetail.mockImplementation((id) => Promise.resolve(fixture.detail(id)));
  await expect(fixture.resume()).resolves.toMatchObject({
    savedCount: 2,
    resumedFromTaskId: 'task',
    candidates: [{ externalJobId: '2' }, { externalJobId: '3' }],
  });
  expect(fixture.session.readNext).toHaveBeenCalledTimes(1);
  expect(fixture.session.readDetail.mock.calls.map(([id]) => id)).toEqual(['1', '2', '2', '3']);
  expect(fixture.save.mock.calls.map(([job]) => job.externalJobId)).toEqual(['1', '2', '3']);
  await expect(fixture.resume()).rejects.toMatchObject({ category: 'session_unavailable' });
});

it('恢复再次失败后拒绝旧任务引用，换代不能继续旧批次', async () => {
  const fixture = batchFixture();
  await fixture.connect();
  fixture.session.readDetail.mockRejectedValue(recoverableDetail());
  await expect(fixture.next()).rejects.toThrow();
  await expect(fixture.resume()).rejects.toThrow();
  await expect(fixture.resume()).rejects.toMatchObject({ category: 'session_unavailable' });
  expect(fixture.session.resume).toHaveBeenCalledTimes(3);
  await fixture.connect();
  await expect(fixture.resume()).rejects.toMatchObject({ category: 'session_unavailable' });
});

assertExamples(['expired', 'cancelled'] as const)('恢复 %s 时不请求剩余详情', async (mode) => {
  let now = 1000;
  const fixture = batchFixture(() => now);
  await fixture.connect();
  fixture.session.readDetail.mockRejectedValue(recoverableDetail());
  await expect(fixture.next()).rejects.toThrow();
  if (mode === 'expired') now += 600_000;
  else fixture.controller.abort();
  await expect(fixture.resume()).rejects.toThrow();
  expect(fixture.session.resume).toHaveBeenCalledTimes(1);
  expect(fixture.session.readDetail).toHaveBeenCalledTimes(1);
});

it('恢复命令必须引用稳定任务 ID 并明确确认官网正常', () => {
  const command = {
    action: 'resume',
    generation: 1,
    sourceTaskId: '550e8400-e29b-41d4-a716-446655440000',
    browserRecovered: true,
  };
  expect(bossCommandSchema.safeParse(command).success).toBe(true);
  expect(bossCommandSchema.safeParse({ ...command, browserRecovered: false }).success).toBe(false);
  expect(bossCommandSchema.safeParse({ ...command, sourceTaskId: 'not-a-task' }).success).toBe(
    false,
  );
});

it('多段恢复仅补剩余职位，每条只提交一次，不重复读取列表', async () => {
  const f = batchFixture();
  await f.connect();
  let blocked = '2';
  f.session.readDetail.mockImplementation((id) =>
    id === blocked ? Promise.reject(recoverableDetail()) : Promise.resolve(f.detail(id)),
  );
  await expect(f.next()).rejects.toThrow();
  blocked = '3';
  await expect(f.resume('task', 'r1')).rejects.toThrow();
  await expect(f.resume('task', 'stale')).rejects.toThrow();
  blocked = '';
  await expect(f.resume('r1', 'r2')).resolves.toMatchObject({
    savedCount: 1,
    resumedFromTaskId: 'r1',
  });
  expect(f.session.readNext).toHaveBeenCalledTimes(1);
  expect(f.session.readDetail.mock.calls.map(([id]) => id)).toEqual(['1', '2', '2', '3', '3']);
  expect(f.save.mock.calls.map(([job]) => job.externalJobId)).toEqual(['1', '2', '3']);
});

it('五次恢复耗尽后拒绝第六次，未更新检查不消耗有效次数', async () => {
  const f = batchFixture();
  await f.connect();
  f.session.readDetail.mockRejectedValue(recoverableDetail());
  await expect(f.next()).rejects.toThrow();
  f.session.resume.mockRejectedValueOnce(
    new PlatformError('session_unavailable', null, 'context_unchanged'),
  );
  await expect(f.resume()).rejects.toThrow();
  let source = 'task';
  for (let i = 1; i <= 5; i++) {
    const id = `r${String(i)}`;
    await expect(f.resume(source, id)).rejects.toThrow();
    source = id;
  }
  await expect(f.resume(source, 'r6')).rejects.toThrow();
  expect(f.session.readDetail).toHaveBeenCalledTimes(6);
  expect(f.session.resume).toHaveBeenCalledTimes(11);
});

it('恢复不能延长原批次十分钟期限', async () => {
  let now = 1000;
  const f = batchFixture(() => now);
  await f.connect();
  f.session.readDetail.mockRejectedValue(recoverableDetail());
  await expect(f.next()).rejects.toThrow();
  now += 590000;
  await expect(f.resume('task', 'r1')).rejects.toThrow();
  now += 10000;
  await expect(f.resume('r1', 'r2')).rejects.toThrow();
  expect(f.session.resume).toHaveBeenCalledTimes(3);
});

it('恢复中的网络错误不能继续沿用 37 恢复链', async () => {
  const f = batchFixture();
  await f.connect();
  f.session.readDetail.mockRejectedValueOnce(recoverableDetail());
  await expect(f.next()).rejects.toThrow();
  f.session.readDetail.mockRejectedValueOnce(new PlatformError('network_error'));
  await expect(f.resume('task', 'r1')).rejects.toMatchObject({ category: 'network_error' });
  await expect(f.resume('r1', 'r2')).rejects.toMatchObject({ category: 'session_unavailable' });
  expect(f.session.resume).toHaveBeenCalledTimes(2);
  expect(f.session.readDetail).toHaveBeenCalledTimes(2);
});

it('显式浏览器模式透传给连接端口，省略时不改变历史命令', async () => {
  const fixture = batchFixture();
  const connect = vi.fn(() => Promise.resolve(fixture.session));
  const service = new BossPlatformService({ connect }, fixture.repository);
  const command = bossCommandSchema.parse({
    action: 'connect',
    portFile: '/fixture/DevToolsActivePort',
    targetId: 'test',
    acquisitionMode: 'browser',
  });
  await service.execute(command, 'task', fixture.controller.signal);
  expect(connect).toHaveBeenCalledWith(command, fixture.controller.signal);
  expect(bossCommandSchema.safeParse({ ...command, acquisitionMode: 'automatic' }).success).toBe(
    false,
  );
  const legacy = bossCommandSchema.parse({
    action: 'connect',
    portFile: '/fixture/DevToolsActivePort',
    targetId: 'test',
  });
  expect(legacy).not.toHaveProperty('acquisitionMode');
});

it('automatically saves one complete batch in serial order without reading another page', async () => {
  const fixture = batchFixture();
  await fixture.connect();
  expect(await fixture.next()).toMatchObject({ savedCount: 3, hasMore: true });
  expect(fixture.events).toEqual([
    'detail:1',
    'save:1',
    'detail:2',
    'save:2',
    'detail:3',
    'save:3',
  ]);
  expect(fixture.session.readNext).toHaveBeenCalledTimes(1);
  expect(fixture.repository.recordProgress).toHaveBeenLastCalledWith(
    'task',
    1,
    expect.objectContaining({ stage: 'complete', total: 3, processed: 3, saved: 3, failure: null }),
    expect.any(Number),
  );
});

it('stops after a detail failure, retains committed jobs and freezes retries without closing CDP', async () => {
  const fixture = batchFixture();
  await fixture.connect();
  fixture.session.readDetail.mockImplementation((id) => {
    if (id === '2') return Promise.reject(new PlatformError('parse_changed'));
    return Promise.resolve(fixture.detail(id));
  });
  await expect(fixture.next()).rejects.toMatchObject({ category: 'parse_changed' });
  expect(fixture.save).toHaveBeenCalledTimes(1);
  expect(fixture.session.readDetail.mock.calls.map(([id]) => id)).toEqual(['1', '2']);
  await expect(fixture.next()).rejects.toMatchObject({ category: 'session_unavailable' });
  expect(fixture.session.readNext).toHaveBeenCalledTimes(1);
  expect(fixture.session.disconnect).not.toHaveBeenCalled();
  expect(fixture.repository.recordProgress).toHaveBeenLastCalledWith(
    'task',
    1,
    expect.objectContaining({
      stage: 'detail',
      currentExternalJobId: '2',
      total: 3,
      saved: 1,
      failure: { category: 'parse_changed', businessCode: null, reason: null },
    }),
    expect.any(Number),
  );
});

it('详情请求前记录稳定身份，成功后清除检查点且拒绝 URL 和凭据字段', async () => {
  const fixture = batchFixture();
  await fixture.connect();
  fixture.session.readDetail.mockImplementation((id) => {
    expect(fixture.repository.recordProgress.mock.lastCall?.[2]).toMatchObject({
      stage: 'detail',
      currentExternalJobId: id,
    });
    return Promise.resolve(fixture.detail(id));
  });
  const result = await fixture.next();
  expect(result.progress).not.toHaveProperty('currentExternalJobId');
  const progress = result.progress;
  for (const id of ['job:1981234567', 'a:80123456'])
    expect(
      platformProgressSchema.safeParse({ ...progress, currentExternalJobId: id }).success,
    ).toBe(true);
  expect(
    platformProgressSchema.safeParse({ ...progress, currentExternalJobId: 'abc_12-~' }).success,
  ).toBe(true);
  for (const id of [
    '',
    'https://www.zhipin.com/job_detail/id.html?securityId=secret',
    'id\ncookie=secret',
    'other:123',
    'job:0',
    'job:01',
    'job:123?token=secret',
    'job:123:456',
    'x'.repeat(513),
  ])
    expect(
      platformProgressSchema.safeParse({ ...progress, currentExternalJobId: id }).success,
    ).toBe(false);
  expect(platformProgressSchema.safeParse({ ...progress, securityId: 'secret' }).success).toBe(
    false,
  );
  expect(platformProgressSchema.safeParse(progress).success).toBe(true);
});

it('断线更新当前代次，旧连接通知和显式关闭不污染新连接', async () => {
  const fixture = batchFixture();
  const listeners: (() => void)[] = [];
  const unsubscribe = vi.fn();
  const provider = {
    connect: () =>
      Promise.resolve({
        ...fixture.session,
        onDisconnected: (listener: () => void) => {
          listeners.push(listener);
          return unsubscribe;
        },
      }),
  };
  const service = new BossPlatformService(provider, fixture.repository);
  const command = {
    action: 'connect' as const,
    portFile: '/fixture/DevToolsActivePort',
    targetId: 'test',
  };
  await service.execute(command, 'first', fixture.controller.signal);
  listeners[0]?.();
  expect(fixture.repository.setStatus).toHaveBeenLastCalledWith(
    1,
    'unavailable',
    expect.any(Number),
  );
  await service.execute(command, 'second', fixture.controller.signal);
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  listeners[0]?.();
  expect(fixture.repository.setStatus).toHaveBeenLastCalledWith(2, 'connected', expect.any(Number));
  await expect(
    service.execute({ action: 'next', generation: 2 }, 'next', fixture.controller.signal),
  ).resolves.toMatchObject({ savedCount: 3 });
  service.close();
  listeners[1]?.();
  expect(fixture.repository.setStatus).toHaveBeenLastCalledWith(
    2,
    'disconnected',
    expect.any(Number),
  );
});

it('订阅时已经断线不能宣称连接成功', async () => {
  const fixture = batchFixture();
  const service = new BossPlatformService(
    {
      connect: () =>
        Promise.resolve({
          ...fixture.session,
          onDisconnected: (listener: () => void) => {
            listener();
            return () => undefined;
          },
        }),
    },
    fixture.repository,
  );
  await expect(
    service.execute(
      { action: 'connect', portFile: '/fixture/DevToolsActivePort', targetId: 'test' },
      'task',
      fixture.controller.signal,
    ),
  ).rejects.toMatchObject({ category: 'session_unavailable' });
  expect(fixture.repository.setStatus).toHaveBeenLastCalledWith(
    1,
    'unavailable',
    expect.any(Number),
  );
});

assertExamples(['list', 'detail'] as const)(
  '在 %s 等待期间断线拒绝迟到结果，不提交或覆盖不可用状态',
  async (stage) => {
    const fixture = batchFixture();
    let disconnected: (() => void) | undefined;
    const service = new BossPlatformService(
      {
        connect: () =>
          Promise.resolve({
            ...fixture.session,
            onDisconnected: (listener: () => void) => {
              disconnected = listener;
              return () => undefined;
            },
          }),
      },
      fixture.repository,
    );
    await service.execute(
      { action: 'connect', portFile: '/fixture/DevToolsActivePort', targetId: 'test' },
      'connect',
      fixture.controller.signal,
    );
    if (stage === 'list')
      fixture.session.readNext.mockImplementation(() => {
        disconnected?.();
        return Promise.resolve({ candidates: [], hasMore: false });
      });
    else
      fixture.session.readDetail.mockImplementation((id) => {
        disconnected?.();
        return Promise.resolve(fixture.detail(id));
      });
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    await expect(
      service.execute({ action: 'next', generation: 1 }, 'next', fixture.controller.signal, logger),
    ).rejects.toMatchObject({ category: 'session_unavailable', reason: 'browser_disconnected' });
    expect(logger.warn).toHaveBeenCalledWith(
      'platform.connection.lost',
      expect.objectContaining({ stage, taskId: 'next', page: 1 }),
    );
    expect(fixture.save).not.toHaveBeenCalled();
    expect(fixture.repository.setStatus).toHaveBeenLastCalledWith(
      1,
      'unavailable',
      expect.any(Number),
    );
  },
);

assertExamples(['cancel', 'generation'] as const)(
  'rejects a late detail after %s before saving or requesting more',
  async (mode) => {
    const fixture = batchFixture();
    await fixture.connect();
    fixture.session.readDetail.mockImplementation((id) => {
      if (mode === 'cancel') fixture.controller.abort();
      else fixture.repository.reset(0);
      return Promise.resolve(fixture.detail(id));
    });
    await expect(fixture.next()).rejects.toThrow();
    expect(fixture.save).not.toHaveBeenCalled();
    expect(fixture.session.readDetail).toHaveBeenCalledTimes(1);
  },
);

it('retains CDP after request failure, freezes actions, and closes on explicit disconnect or shutdown', async () => {
  let generation = 0;
  const repository: PlatformRepository = {
    reset: () => ++generation,
    generation: () => generation,
    setStatus: vi.fn(),
    save: () => 'unused',
    recordProgress: vi.fn(),
  };
  const disconnect = vi.fn();
  const readNext = vi.fn().mockRejectedValue(new PlatformError('access_blocked', 37));
  const provider = { connect: vi.fn().mockResolvedValue({ disconnect, readNext }) };
  const service = new BossPlatformService(provider, repository);
  const signal = new AbortController().signal;
  const connect = {
    action: 'connect' as const,
    portFile: '/profile/DevToolsActivePort',
    targetId: 'valid',
  };
  // 1、失败后只冻结，不释放授权或自动重连，重复调用不再访问上游。
  await service.execute(connect, 'task', signal);
  await expect(
    service.execute({ action: 'next', generation }, 'task', signal),
  ).rejects.toMatchObject({ category: 'access_blocked' });
  await expect(
    service.execute({ action: 'next', generation }, 'task', signal),
  ).rejects.toMatchObject({ category: 'session_unavailable' });
  expect(readNext).toHaveBeenCalledTimes(1);
  expect(provider.connect).toHaveBeenCalledTimes(1);
  expect(disconnect).not.toHaveBeenCalled();
  // 2、用户断开、替换及 Worker 退出均释放连接；重复 close 无额外操作。
  await service.execute({ action: 'disconnect', generation }, 'task', signal);
  expect(disconnect).toHaveBeenCalledTimes(1);
  await service.execute(connect, 'task', signal);
  await service.execute(connect, 'task', signal);
  expect(disconnect).toHaveBeenCalledTimes(2);
  service.close();
  service.close();
  expect(disconnect).toHaveBeenCalledTimes(3);
});
