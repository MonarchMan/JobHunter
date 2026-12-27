import { assertExamples } from '../../../scripts/test/examples.js';
import { parseCandidateProfile, type CandidateProfileData } from '@jobhunter/user/contracts';
import { parseNormalizedJob } from '@jobhunter/recruitment/contracts/domain';
import { describe, expect, it } from 'vitest';
import { roleRatio } from '../src/scoring/recruitment-scoring.js';
import {
  calculateDeterministicMatch,
  parseDeterministicMatchOutput,
  type DeterministicMatchInput,
} from '../src/index.js';
import { requirementStatements } from '../src/scoring/requirement-language.js';

const profile = parseCandidateProfile({
  targetRoles: ['研发'],
  domains: [],
  education: [],
  skills: [],
  projects: [],
  workExperience: [],
  yearsOfExperience: 1,
  managementExperience: null,
  preferences: {
    locations: [],
    companySizes: [],
    employmentTypes: [],
    excludedTerms: [],
    remoteAccepted: null,
  },
});
const job = parseNormalizedJob({
  companyId: '018f0000-0000-7000-8000-000000000001',
  sourceId: '018f0000-0000-7000-8000-000000000002',
  externalJobId: 'qualification-case',
  title: '后端开发工程师',
  department: null,
  jobFamily: '研发',
  locations: [],
  employmentType: '全职',
  experienceText: null,
  educationText: null,
  recruitmentCategory: 'social',
  description: '要求 Java',
  detailUrl: 'https://example.com/jobs/1',
  applyUrl: 'https://example.com/jobs/1',
  publishedAt: null,
});

it('没有有效入库大类时从标题推断专业方向', () => {
  const process = { ...job, title: '电池工艺工程师', jobFamily: null };
  expect(roleRatio(['工艺'], '电芯工艺', process)).toBe(1);
  expect(roleRatio(['工艺'], '薄膜工艺', process)).toBe(0.4);
  expect(roleRatio(['研发'], null, process)).toBe(0);
  expect(roleRatio(['工艺'], '电芯工艺', { ...process, jobFamily: '未登记分类' })).toBe(1);
});

it('匹配沿用入库分类，直到同步按新规则更新职位', () => {
  const stored = { ...job, title: '端侧大模型推理实习生', jobSubfamily: '算法' };
  expect(roleRatio(['研发'], '算法', stored)).toBe(1);
  expect(roleRatio(['研发'], '模型推理', stored)).toBe(0.4);
  expect(roleRatio(['研发'], '模型推理', { ...stored, jobSubfamily: '模型推理' })).toBe(1);
});

it('缺失或跨类的二级只按已存一级比较，其他仍表示未知', () => {
  const stored = { ...job, title: '电池工艺工程师' };
  expect(roleRatio(['工艺'], '电芯工艺', stored)).toBe(0);
  expect(roleRatio(['研发'], '算法', stored)).toBe(0.7);
  expect(roleRatio(['研发'], '算法', { ...stored, jobSubfamily: '电芯工艺' })).toBe(0.7);
  expect(roleRatio(['研发'], '算法', { ...job, jobFamily: '其他' })).toBeNull();
});

/** 保留原有资格解析回归，只通过当前引擎计算，不维护旧算法测试。 */
function score(
  description: string,
  facts: Partial<CandidateProfileData> = {},
  category: 'social' | 'internship' = 'social',
): ReturnType<typeof calculateDeterministicMatch> {
  return parseDeterministicMatchOutput(
    calculateDeterministicMatch({
      profile: parseCandidateProfile({ ...profile, ...facts }),
      job: { ...job, description, recruitmentCategory: category },
      company: { sizeCategory: null, industry: null },
      understanding: null,
    }),
  );
}

describe('current qualification semantics', () => {
  assertExamples([
    ['要求3年以下工作经验', 1, 'eligible'],
    ['要求3年以下工作经验', 4, 'excluded'],
    ['要求至少三年工作经验', 1, 'excluded'],
    ['要求至少三年工作经验', 3, 'eligible'],
    ['要求三至五年工作经验', 4, 'eligible'],
    ['要求三至五年工作经验', 6, 'excluded'],
    ['要求不满三年工作经验', 3, 'excluded'],
    ['要求超过三年工作经验', 3, 'excluded'],
    ['必须具备3年工作经验且有Java经验优先', 1, 'excluded'],
    ['3年工作经验优先', 1, 'eligible'],
    ['工作经验不限', 0, 'eligible'],
    ['工作经验不少于3年', 1, 'excluded'],
    ['工作经验不低于3年', 3, 'eligible'],
    ['工作经验不少于3年且不超过5年', 6, 'excluded'],
    ['工作经验不少于3年且不超过5年', 4, 'eligible'],
  ] as const)('compares %s with %s years', (text, years, expected) => {
    expect(score(text, { yearsOfExperience: years }).filterStatus).toBe(expected);
  });

  it('preserves three-valued alternatives and local waivers', () => {
    const matchingConstraints = {
      targetSubfamily: null,
      graduationYear: null,
      studentStatus: 'graduated' as const,
      internshipDaysPerWeek: null,
      internshipMonths: null,
      availableFrom: null,
    };
    expect(score('要求不限年级的在校生', { matchingConstraints }, 'internship').filterStatus).toBe(
      'excluded',
    );
    expect(score('要求在校生且年级不限', { matchingConstraints }, 'internship').filterStatus).toBe(
      'excluded',
    );
    expect(score('不要求在校生', { matchingConstraints }, 'internship').filterStatus).toBe(
      'eligible',
    );
    expect(score('2026-02-30前到岗', { matchingConstraints }, 'internship').filterStatus).toBe(
      'uncertain',
    );
    expect(score('要求3年以上工作经验或硕士学历', { yearsOfExperience: 1 }).filterStatus).toBe(
      'uncertain',
    );
    expect(score('要求3年以上工作经验或硕士学历', { yearsOfExperience: 4 }).filterStatus).toBe(
      'eligible',
    );
  });

  it('resolves degree alternatives without silently accepting unsupported nesting', () => {
    const education = [
      {
        institution: null,
        degree: '本科',
        field: null,
        startDate: null,
        endDate: null,
        evidence: [],
      },
    ];
    expect(score('要求本科或硕士学历', { education }).filterStatus).toBe('eligible');
    expect(
      score('要求3年工作经验或硕士学历', { education, yearsOfExperience: 1 }).filterStatus,
    ).toBe('excluded');
    expect(
      score('要求3年工作经验或（硕士且有证书）', { education, yearsOfExperience: 4 }).filterStatus,
    ).toBe('uncertain');
  });
});

/** 合成输入只声明教育结束日期，不从系统时间推导学籍。 */
function graduationInput(
  description: string,
  dates: (string | null)[],
  category: 'internship' | 'campus' = 'internship',
): DeterministicMatchInput {
  return {
    profile: parseCandidateProfile({
      ...profile,
      targetRoles: [],
      education: dates.map((endDate) => ({
        institution: null,
        degree: null,
        field: null,
        startDate: null,
        endDate,
        evidence: [],
      })),
      yearsOfExperience: null,
    }),
    job: parseNormalizedJob({
      ...job,
      title: '开发',
      employmentType: null,
      recruitmentCategory: category,
      description,
    }),
    understanding: null,
    company: { sizeCategory: null, industry: null },
  };
}

describe('MCH-023 graduation eligibility', () => {
  it('recognizes a structured education field without inventing a residual qualification', () => {
    const sample = graduationInput('负责开发', ['2027-07']);
    expect(
      calculateDeterministicMatch({
        ...sample,
        job: { ...sample.job, educationText: '仅限2027届毕业生' },
      }).filterStatus,
    ).toBe('eligible');
  });
  assertExamples([
    ['面向2027届毕业生（2026年9月-2027年8月期间毕业）', ['2026-09'], 'eligible'],
    ['2026-09至2027-08毕业', ['2027-08'], 'eligible'],
    ['2026-09至2027-08毕业', ['2026-08'], 'excluded'],
    ['2026-09至2027-08毕业', ['2027-09'], 'excluded'],
    ['2026-09至2027-08毕业', ['2025-07', '2028-07'], 'excluded'],
    ['2026-09至2027-08毕业', ['2025-07', '2027-07'], 'uncertain'],
    ['2026-09至2027-08毕业', ['2026-12', '2027-07'], 'eligible'],
    ['2026-09至2027-08毕业', ['2025-07', null], 'uncertain'],
    ['2026-09至2027-08毕业', ['2027'], 'uncertain'],
    ['2026-09至2027-08毕业', ['2027-02-30'], 'uncertain'],
    ['2026-13至2027-08毕业', ['2027-07'], 'uncertain'],
    ['2027-09至2026-08毕业', ['2027-07'], 'uncertain'],
    ['2026-09至2027-08毕业', [], 'uncertain'],
    ['仅限2026届、2028届', ['2027-07'], 'excluded'],
    ['仅限2026届、2028届', ['2028-07'], 'eligible'],
    ['仅限26、28届', ['2026-07'], 'eligible'],
    ['仅限2026至2028届', ['2027-07'], 'eligible'],
    ['25届、26届在校生均可', ['2025-07', '2028-07'], 'uncertain'],
    ['2027届优先', ['2028-07'], 'eligible'],
    ['2027届（特殊情况另议）', ['2028-07'], 'uncertain'],
    ['2027届及以后', ['2028-07'], 'uncertain'],
    ['非2027届', ['2027-07'], 'uncertain'],
    ['2026-09至2027-08毕业且每周至少4天', ['2027-07'], 'uncertain'],
    ['2027届或具备相关工作经验', ['2028-07'], 'uncertain'],
    ['2027届在读', ['2027-07'], 'uncertain'],
  ] as const)('%s / %j → %s', (text, dates, expected) => {
    const result = parseDeterministicMatchOutput(
      calculateDeterministicMatch(graduationInput(text, [...dates])),
    );
    expect(result.filterStatus).toBe(expected);
  });
  it('applies current graduation rules to campus and preserves evidence', () => {
    const sample = graduationInput(
      '面向2027届毕业生（2026年9月-2027年8月期间毕业）',
      ['2025-07', '2028-07'],
      'campus',
    );
    const current = calculateDeterministicMatch(sample);
    expect(current.filterStatus).toBe('excluded');
    expect(
      current.ruleOutcomes.flatMap((item) => item.evidence).map((item) => item.path),
    ).toContain('/education/1/endDate');
    expect(calculateDeterministicMatch(sample)).toEqual(current);
  });
});

/** 最小职位原文夹具，不读取真实数据或参考标签。 */
function extract(description: string): string[] {
  return requirementStatements({
    ...job,
    title: '开发实习生',
    employmentType: '实习',
    recruitmentCategory: 'internship',
    description,
  }).map((node) => node.text);
}

describe('requirement introduction boundary', () => {
  assertExamples([
    '1、参与Java接口开发',
    '1. 负责Python服务开发',
    '（一）掌握TypeScript',
    '1）2027届本科及以上学历在读',
  ])('recovers a separated numbered requirement: %s', (line) => {
    expect(extract(`团队介绍：团队使用Rust\n持续探索新技术\n\n${line}\n2、熟悉SQL`)).toEqual([
      line,
      '2、熟悉SQL',
    ]);
  });
  it('does not resume for blank lines or numbered benefits/introductions', () => {
    expect(extract('福利待遇\n\n1、提供住房补贴\n2、团队使用Java\n\n还有Python技术分享')).toEqual(
      [],
    );
  });
  it('requires a paragraph boundary for implicit recovery', () => {
    expect(extract('团队介绍：平台研发\n1、负责全球Java平台')).toEqual([]);
  });
  it('resumes at explicit headings and stops at later benefits', () => {
    expect(
      extract('公司介绍：使用Rust\n岗位职责：负责Java接口\n福利待遇：Python课程\n\n1、提供补贴'),
    ).toEqual(['岗位职责：负责Java接口']);
  });
});
