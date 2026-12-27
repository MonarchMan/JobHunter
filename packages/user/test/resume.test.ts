import { assertPromptMatchesDefinition } from '@jobhunter/common/agent';
import { describe, expect, it } from 'vitest';
import {
  ResumeMediaError,
  detectResumeMediaType,
  extractResumeProfileByRules,
  parseResumeProfileAgentOutput,
  parseResumePolishAgentOutput,
  parseResumeText,
  resumeProfileAgentDefinition,
  resumeProfilePrompt,
  resumePolishAgentDefinition,
  resumePolishPrompt,
  toCandidateProfile,
} from '../src/resume/index.js';
import {
  mergeProfileVersion,
  parseCandidateProfile,
  type CandidateProfileData,
} from '../src/domain/index.js';

const encoder = new TextEncoder();
const emptyPreferences: CandidateProfileData['preferences'] = {
  locations: [],
  companySizes: [],
  employmentTypes: [],
  excludedTerms: [],
  remoteAccepted: null,
};

describe('resume media detection and deterministic parsing', () => {
  it('accepts strict UTF-8 text and applies the pre-model quality and size gates', async () => {
    const text = '候选人具备 TypeScript、Python、RAG 和 Agent 系统开发经验。'.repeat(5);
    const bytes = encoder.encode(text);
    expect(detectResumeMediaType(bytes).mediaType).toBe('text/plain');
    await expect(parseResumeText(bytes, 'text/plain')).resolves.toMatchObject({
      status: 'parsed',
      text,
    });
    await expect(
      parseResumeText(bytes, 'text/plain', { maximumExtractedCharacters: 100 }),
    ).resolves.toMatchObject({ status: 'failed', text: null });
    await expect(parseResumeText(encoder.encode('太短'), 'text/plain')).resolves.toMatchObject({
      status: 'failed',
      text: null,
    });
  });

  it('rejects binary and non-DOCX ZIP input without trusting a file extension', () => {
    expect(() => detectResumeMediaType(new Uint8Array([0, 159, 146, 150]))).toThrow(
      ResumeMediaError,
    );
    const fakeZip = new Uint8Array(30);
    new DataView(fakeZip.buffer).setUint32(0, 0x04034b50, true);
    expect(() => detectResumeMediaType(fakeZip)).toThrow(/not a valid DOCX/);
  });

  it('honors cancellation before parser work starts', async () => {
    const abort = new AbortController();
    abort.abort();
    await expect(
      parseResumeText(encoder.encode('readable text'.repeat(20)), 'text/plain', {
        signal: abort.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('rule-first resume profile extraction', () => {
  const structuredResume = `候选人邮箱 candidate@example.com

求职意向
后端研发

教育经历
示例大学 | 本科 | 软件工程 | 2019.09-2023.06

工作/实习经历
示例科技 | 后端开发实习生 | 2022.07-2022.12
- 使用 TypeScript 开发任务调度接口
- 补充失败重试与监控告警

项目经历
任务调度系统 | 后端负责人 | 2023.01-2023.06
- 设计任务状态机与幂等执行机制
- 实现任务失败后的指数退避重试

专业技能
编程语言：TypeScript、Python`;

  it('maps clear sections and dated entries without a model', () => {
    const result = extractResumeProfileByRules(structuredResume, emptyPreferences);
    expect(result).toMatchObject({
      kind: 'extracted',
      profile: {
        basicInfo: { email: 'candidate@example.com' },
        targetRoles: ['后端研发'],
        education: [{ institution: '示例大学', degree: '本科', field: '软件工程' }],
        workExperience: [
          {
            organization: '示例科技',
            title: '后端开发实习生',
            highlights: ['使用 TypeScript 开发任务调度接口', '补充失败重试与监控告警'],
          },
        ],
        projects: [{ name: '任务调度系统', role: '后端负责人' }],
        skills: [{ name: 'TypeScript' }, { name: 'Python' }],
        professionalSkills: '编程语言包括TypeScript、Python。',
      },
    });
  });

  it('turns skill-name rows into separate complete delivery sentences', () => {
    const result = extractResumeProfileByRules(
      structuredResume.replace(
        '编程语言：TypeScript、Python',
        '- TypeScript、React\n- Python、SQL',
      ),
      emptyPreferences,
    );
    expect(result).toMatchObject({
      kind: 'extracted',
      profile: {
        professionalSkills: '相关技能包括TypeScript、React。\n相关技能包括Python、SQL。',
      },
    });
  });

  it('falls back as a whole when an experience entry has no explicit bullet structure', () => {
    const ambiguous = structuredResume.replace(
      '- 使用 TypeScript 开发任务调度接口\n- 补充失败重试与监控告警',
      '使用 TypeScript 开发任务调度接口并补充监控告警',
    );
    expect(extractResumeProfileByRules(ambiguous, emptyPreferences)).toEqual({
      kind: 'fallback',
      reason: 'ambiguous_entry',
    });
  });
});

describe('resume profile Agent boundary schema', () => {
  const empty = {
    targetRoles: [],
    education: [],
    workExperience: [],
    projects: [],
    professionalSkills: [],
    domains: [],
    yearsOfExperience: null,
    managementExperience: null,
  };
  it('accepts evidence-backed facts while keeping user preferences out of Agent output', () => {
    assertPromptMatchesDefinition(resumeProfilePrompt, resumeProfileAgentDefinition);
    const extracted = 'TypeScript 与 RAG Agent 应用开发经验';
    const fact = {
      value: extracted,
      confidence: 0.95,
      evidenceRefs: [{ start: 0, end: extracted.length, summary: '完整技能描述' }],
    };
    const output = parseResumeProfileAgentOutput(
      { ...empty, targetRoles: [{ ...fact, value: 'Agent 开发' }], professionalSkills: [fact] },
      extracted,
    );
    expect(toCandidateProfile(output, emptyPreferences).skills).toEqual([]);
    expect(toCandidateProfile(output, emptyPreferences).professionalSkills).toBe(extracted);
    expect(output).not.toHaveProperty('preferences');
  });

  it('maps evidence-backed basic information and rejects out-of-range contact evidence', () => {
    // 1、使用合成联系方式验证基础信息只通过已校验的事实值映射。
    const extracted = '姓名：测试候选人 电话：13800000000 邮箱：candidate@example.com';
    /** 为合成基础信息生成精确的原文区间和脱敏摘要。 */
    const fact = (
      value: string,
      summary: string,
    ): {
      value: string;
      confidence: number;
      evidenceRefs: { start: number; end: number; summary: string }[];
    } => ({
      value,
      confidence: 0.95,
      evidenceRefs: [
        { start: extracted.indexOf(value), end: extracted.indexOf(value) + value.length, summary },
      ],
    });
    const input = {
      ...empty,
      basicInfo: {
        name: fact('测试候选人', '候选人姓名'),
        phone: fact('13800000000', '候选人电话'),
        email: fact('candidate@example.com', '候选人邮箱'),
        location: null,
        website: null,
      },
    };
    const output = parseResumeProfileAgentOutput(input, extracted);
    expect(toCandidateProfile(output, emptyPreferences).basicInfo).toEqual({
      name: '测试候选人',
      phone: '13800000000',
      email: 'candidate@example.com',
      location: null,
      website: null,
    });
    expect(() => parseResumeProfileAgentOutput(input, extracted.slice(0, -1))).toThrow(
      /range exceeds/,
    );
    // 简历缺少基本信息时不能从其他事实推断。
    const missing = toCandidateProfile(
      parseResumeProfileAgentOutput(empty, extracted),
      emptyPreferences,
    );
    expect(missing.basicInfo).toEqual({
      name: null,
      phone: null,
      email: null,
      location: null,
      website: null,
    });
  });
  it('requires the model to output completed education dates', () => {
    const extracted = '某大学 计算机科学 2020年9月';
    const output = parseResumeProfileAgentOutput(
      {
        ...empty,
        education: [
          {
            institution: '某大学',
            degree: '本科',
            field: '计算机科学',
            startDate: '2020-09-01',
            endDate: null,
            highlights: [],
            evidenceRefs: [{ start: 0, end: extracted.length, summary: '教育经历' }],
          },
        ],
      },
      extracted,
    );
    expect(output.education[0]?.startDate).toBe('2020-09-01');
  });
});

describe('resume polish Agent boundary schema', () => {
  const input = resumePolishAgentDefinition.inputSchema.parse({
    targetRole: '研发',
    selectedSections: ['projects'] as const,
    workExperience: null,
    projects: [
      {
        name: '任务调度系统',
        role: '后端开发',
        highlights: ['开发任务重试功能', '降低失败任务人工处理成本'],
      },
    ],
  });

  it('keeps prompt and Agent versions aligned and accepts selected section suggestions', () => {
    expect(() => {
      assertPromptMatchesDefinition(resumePolishPrompt, resumePolishAgentDefinition);
    }).not.toThrow();
    expect(
      parseResumePolishAgentOutput(
        {
          workExperience: null,
          projects: [['实现任务重试机制，降低失败任务的人工处理成本。']],
        },
        input,
      ),
    ).toEqual({
      workExperience: null,
      projects: [['实现任务重试机制，降低失败任务的人工处理成本。']],
    });
  });

  it('rejects content for unselected sections and changed entry counts', () => {
    expect(() =>
      parseResumePolishAgentOutput(
        { workExperience: [['不应出现']], projects: [['项目建议']] },
        input,
      ),
    ).toThrow(/Unselected resume section/);
    expect(() =>
      parseResumePolishAgentOutput({ workExperience: null, projects: [] }, input),
    ).toThrow(/does not match source section/);
  });
});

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
