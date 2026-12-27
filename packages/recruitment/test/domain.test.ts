import { describe, expect, it } from 'vitest';
import { parseId, utcInstant } from '@jobhunter/common/domain';
import {
  decideExplicitClosure,
  decideJobMerge,
  decideMissingTransition,
  decideObservedTransition,
  isJobDetailFresh,
  normalizedJobContentHash,
  parseNormalizedJob,
  revisionNumber,
  type NormalizedJob,
} from '../src/domain/index.js';
import { assertExamples } from '../../../scripts/test/examples.js';
import { classifyJobRegion } from '../src/sync/region-policy.js';

const IDS = {
  company: '018f0000-0000-7000-8000-000000000001',
  source: '018f0000-0000-7000-8000-000000000002',
  job: '018f0000-0000-7000-8000-000000000003',
} as const;

/** 每次从未归一化的官网字段构造职位，允许覆盖单个字段。 */
function normalizedJob(overrides: Record<string, unknown> = {}): NormalizedJob {
  return parseNormalizedJob({
    companyId: IDS.company,
    sourceId: IDS.source,
    externalJobId: 'job-1',
    title: 'Agent 开发工程师',
    department: '大模型平台',
    jobFamily: '研发',
    locations: ['深圳', '北京', '北京'],
    employmentType: '全职',
    experienceText: '3 年以上',
    educationText: '本科',
    description: '负责 Agent 平台开发。\r\n\r\n  建设评测体系。',
    detailUrl: 'https://careers.example.com/jobs/1#detail',
    applyUrl: 'https://careers.example.com/apply/1',
    publishedAt: 1_700_000_000_000,
    ...overrides,
  });
}

describe('详情有效期', () => {
  it('以真实抓取时刻为起点，恰好满 6 或 36 小时即过期', () => {
    const start = 1_700_000_000_000;
    const hour = 3_600_000;
    expect(isJobDetailFresh(start, start, false)).toBe(true);
    expect(isJobDetailFresh(start, start + 6 * hour - 1, false)).toBe(true);
    expect(isJobDetailFresh(start, start + 6 * hour, false)).toBe(false);
    expect(isJobDetailFresh(start, start + 36 * hour - 1, true)).toBe(true);
    expect(isJobDetailFresh(start, start + 36 * hour, true)).toBe(false);
  });

  it('时钟回退或无效时间均禁止复用', () => {
    expect(isJobDetailFresh(1_000, 999, true)).toBe(false);
    expect(isJobDetailFresh(-1, 0, false)).toBe(false);
    expect(isJobDetailFresh(Number.NaN, 0, false)).toBe(false);
    expect(isJobDetailFresh(0, Number.POSITIVE_INFINITY, true)).toBe(false);
  });
});

describe('normalized jobs and revisions', () => {
  it('normalizes whitespace, URLs, locations and semantic hashes', () => {
    const first = normalizedJob();
    const second = normalizedJob({
      title: '  Agent   开发工程师 ',
      locations: ['北京', '深圳'],
      description: '负责 Agent 平台开发。\n\n建设评测体系。',
    });
    expect(first.locations).toEqual(['北京', '深圳']);
    expect(first.detailUrl).not.toContain('#detail');
    expect(normalizedJobContentHash(first)).toBe(normalizedJobContentHash(second));
  });

  const initial = normalizedJob();
  const jobId = parseId(IDS.job, 'Job');
  const current = {
    jobId,
    identity: { sourceId: initial.sourceId, externalJobId: initial.externalJobId },
    revisionNumber: revisionNumber(1),
    contentHash: normalizedJobContentHash(initial),
    normalized: initial,
  };
  it('returns unchanged for a replay and a field diff for changed content', () => {
    expect(decideJobMerge(current, normalizedJob())).toEqual({
      type: 'unchanged',
      jobId,
      contentHash: current.contentHash,
    });
    const revised = decideJobMerge(current, normalizedJob({ title: '高级 Agent 开发工程师' }));
    expect(revised.type).toBe('revise');
    if (revised.type === 'revise') {
      expect(revised.revisionNumber).toBe(2);
      expect(revised.changes.map((change) => change.field)).toEqual(['title']);
    }
  });

  it('rejects source identity conflicts', () => {
    expect(() => decideJobMerge(current, normalizedJob({ externalJobId: 'job-2' }))).toThrow(
      /identity differs/,
    );
  });
});

describe('job lifecycle', () => {
  const observedAt = utcInstant(1_700_000_000_000);
  const base = {
    status: 'active' as const,
    missingCount: 0,
    lastSeenAt: observedAt,
    closedAt: null,
  };
  const policy = { staleAfterMisses: 2, closeAfterMisses: 3 };

  it.each(['partial', 'unknown'] as const)('%s 覆盖不累计职位缺失次数', (coverage) => {
    expect(decideMissingTransition(base, coverage, policy, observedAt)).toEqual({
      next: base,
      event: null,
    });
  });
  it('moves active to stale and then closed only at complete-sync thresholds', () => {
    const miss = (
      state: Parameters<typeof decideMissingTransition>[0],
      round: number,
    ): ReturnType<typeof decideMissingTransition> =>
      decideMissingTransition(state, 'complete', policy, utcInstant(observedAt + round * 1000));
    const once = miss(base, 1);
    expect(once.next).toMatchObject({ status: 'active', missingCount: 1 });
    const stale = miss(once.next, 2);
    const closed = miss(stale.next, 3);
    expect(stale.event?.reason).toBe('missing_threshold_stale');
    expect(closed.next.status).toBe('closed');
    expect(closed.event?.reason).toBe('missing_threshold_closed');
  });

  it('reopens observed jobs and supports evidence-backed explicit closure', () => {
    const closed = decideExplicitClosure(base, utcInstant(1_700_000_001_000));
    const reopened = decideObservedTransition(closed.next, utcInstant(1_700_000_002_000));
    expect(reopened.next).toMatchObject({ status: 'active', missingCount: 0, closedAt: null });
    expect(reopened.event?.reason).toBe('reobserved');
  });
});

describe('domestic job locations (AUTO-008)', () => {
  assertExamples([
    '嘉兴',
    '佛山',
    '湖州',
    '太仓',
    '太仓市',
    '石河子',
    '儋州',
    '阿坝藏族羌族自治州',
    '呼伦贝尔',
    '阿里地区',
    '张掖',
    '上海',
    '全国',
    '远程',
  ])('recognizes %s without a province prefix', (location) => {
    expect(classifyJobRegion([location])).toBe('domestic');
  });
  it('recognizes official city suffixes, province prefixes and multiple domestic locations', () => {
    expect(classifyJobRegion(['嘉兴市', '广东省佛山市南海区', '湖州 / 柳州'])).toBe('domestic');
  });
  assertExamples(
    [[], [''], ['合成城市'], ['待定'], ['Somewhere']].map((locations) => [locations] as const),
  )('does not accept unknown locations %j', (locations) => {
    expect(classifyJobRegion(locations)).toBe('unknown');
  });
  assertExamples(
    [['新加坡'], ['海外'], ['美国'], ['佛山', '东京'], ['太仓', '海外'], ['中国 / 纽约']].map(
      (locations) => [locations] as const,
    ),
  )('preserves foreign-first exclusion %j', (locations) => {
    expect(classifyJobRegion(locations)).toBe('non_domestic');
  });
});
