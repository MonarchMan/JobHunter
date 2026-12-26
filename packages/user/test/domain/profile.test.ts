import { describe, expect, it } from 'vitest';
import {
  mergeProfileVersion,
  parseCandidateProfile,
  type CandidateProfileData,
} from '../../src/domain/index.js';
/** 构造测试输入或执行断言的辅助逻辑。 */
function profile(overrides: Record<string, unknown> = {}): CandidateProfileData {
  return parseCandidateProfile({
    targetRoles: ['Agent 开发', '大模型应用'],
    preferences: {
      locations: ['北京'],
      companySizes: ['large'],
      employmentTypes: ['全职'],
      excludedTerms: [],
      remoteAccepted: null,
    },
    education: [],
    workExperience: [],
    projects: [],
    skills: [
      {
        name: 'TypeScript',
        level: 'proficient',
        evidence: [{ source: 'resume', quote: 'TypeScript 项目经验' }],
      },
    ],
    domains: ['大模型应用'],
    yearsOfExperience: 3,
    managementExperience: false,
    ...overrides,
  });
}

describe('profile version merge', () => {
  it('校验平台条件的完整性和月薪边界，清空规则保留其他求职偏好', () => {
    const previous = profile();
    expect(previous.preferences).not.toHaveProperty('platformFilters');
    const filters = {
      blockedCompanies: ['甲公司', '乙公司'],
      excludedTitleTerms: ['外包', '销售'],
      recruitmentCategories: ['campus', 'internship'],
      minMonthlySalary: 8000,
      maxMonthlySalary: null,
    };
    const save = (platformFilters: unknown): ReturnType<typeof mergeProfileVersion> =>
      mergeProfileVersion(null, previous, [], { preferences: { platformFilters } });
    const saved = save(filters);
    expect(saved.effective.preferences.platformFilters).toEqual(filters);
    expect(
      save({
        ...filters,
        blockedCompanies: ['乙公司', '甲公司'],
        excludedTitleTerms: ['销售', '外包'],
        recruitmentCategories: ['internship', 'campus'],
      }).contentHash,
    ).toBe(saved.contentHash);
    for (const invalid of [
      { blockedCompanies: ['甲公司'] },
      { ...filters, blockedCompanies: [' '] },
      { ...filters, recruitmentCategories: ['全职'] },
      { ...filters, minMonthlySalary: -1 },
      { ...filters, maxMonthlySalary: 9999.5 },
      { ...filters, maxMonthlySalary: 7999 },
    ]) {
      expect(() => save(invalid)).toThrow();
    }
    expect(() => save({ ...filters, minMonthlySalary: 0, maxMonthlySalary: 0 })).not.toThrow();
    const empty = {
      blockedCompanies: [],
      excludedTitleTerms: [],
      recruitmentCategories: [],
      minMonthlySalary: null,
      maxMonthlySalary: null,
    };
    const cleared = mergeProfileVersion(null, saved.effective, [], {
      preferences: { platformFilters: empty },
    });
    expect(cleared.effective.preferences).toEqual({
      ...previous.preferences,
      platformFilters: empty,
    });
    expect(cleared.contentHash).not.toBe(saved.contentHash);
  });

  it('keeps intended roles optional and independent from job categories', () => {
    const legacy = profile({ targetRoles: ['研发'] });
    expect(legacy.intendedRoles).toBeUndefined();
    expect(legacy).not.toHaveProperty('intendedRoles');
    const corrected = mergeProfileVersion(null, legacy, [], {
      intendedRoles: [' 算法工程师 ', 'Agent 开发工程师'],
    });
    expect(corrected.effective.targetRoles).toEqual(['研发']);
    expect(corrected.effective.intendedRoles).toEqual(['算法工程师', 'Agent 开发工程师']);
    const reordered = mergeProfileVersion(null, legacy, [], {
      intendedRoles: ['Agent 开发工程师', '算法工程师'],
    });
    expect(reordered.contentHash).toBe(corrected.contentHash);
    const locked = mergeProfileVersion(corrected.effective, legacy, ['/intendedRoles']);
    expect(locked.ignoredLockedPaths).toEqual([]);
    expect(locked.effective.intendedRoles).toEqual(corrected.effective.intendedRoles);
    expect(() => profile({ intendedRoles: [' '] })).toThrow();
    expect(() => profile({ intendedRoles: '算法工程师' })).toThrow();
  });

  it('preserves parent and child locked paths while updating unlocked fields', () => {
    const previous = profile();
    const extracted = profile({
      targetRoles: ['大模型算法'],
      preferences: { ...previous.preferences, locations: ['上海'] },
      yearsOfExperience: 4,
    });
    const merged = mergeProfileVersion(previous, extracted, ['/preferences/locations']);
    expect(merged.effective.preferences.locations).toEqual(['北京']);
    expect(merged.effective.targetRoles).toEqual(['大模型算法']);
    expect(merged.effective.yearsOfExperience).toBe(4);

    const parentLocked = mergeProfileVersion(previous, extracted, ['/preferences']);
    expect(parentLocked.effective.preferences).toEqual(previous.preferences);
  });

  it('reports missing lock paths without corrupting the extracted profile', () => {
    const merged = mergeProfileVersion(profile(), profile(), ['/preferences/not-present']);
    expect(merged.ignoredLockedPaths).toEqual(['/preferences/not-present']);
    expect(merged.effective).toEqual(profile());
  });
});
