import { assertExamples } from '../../../scripts/test/examples.js';
import { describe, expect, it } from 'vitest';
import { makeCandidateProfile } from '@jobhunter/user/testing';
import {
  buildProfileSnapshot,
  jobAnalysisAgentDefinition,
  parseJobAnalysisOutput,
  profileSnapshotSchema,
} from '../src/agents/job-analysis-agent.js';

const facts = {
  requiredSkills: [],
  preferredSkills: [],
  minimumYearsExperience: null,
  seniority: null,
  domains: [],
};
/** 验证统一输出边界，不接受关闭块被偷偷生成或开启块缺失。 */
describe('job analysis output sections', () => {
  it('职位分析的任务快照和模型输入均去除平台预筛规则', () => {
    const profile = makeCandidateProfile();
    const preferences = {
      ...profile.preferences,
      platformFilters: {
        blockedCompanies: ['仅本地可见的企业'],
        excludedTitleTerms: ['本地排除词'],
        recruitmentCategories: ['social' as const],
        minMonthlySalary: 13000,
        maxMonthlySalary: null,
      },
    };
    const snapshot = buildProfileSnapshot({ ...profile, preferences });
    expect(snapshot.preferences).toStrictEqual(profile.preferences);
    expect(profileSnapshotSchema.parse({ ...snapshot, preferences }).preferences).toStrictEqual(
      profile.preferences,
    );
  });

  it('按唯一首尾组合截取原文，拒绝改写、歧义和越界引用', () => {
    const input = {
      title: '算法实习生',
      description: String.raw`研究视频\图片、标签/向量、全角／斜杠、全角＼反斜杠`,
      experienceText: null,
      educationText: null,
      recruitmentCategory: 'internship' as const,
      profile: buildProfileSnapshot(makeCandidateProfile()),
      outputs: { understanding: true, match: false, advice: false },
      instructions: '提取职位事实',
    };
    const parse = (
      description: string,
      prefix: string,
      suffix: string,
    ): { field: string; quote: string } | undefined =>
      parseJobAnalysisOutput(
        {
          understanding: {
            ...facts,
            requiredSkills: [
              { value: '技术', evidence: [{ field: 'description', prefix, suffix }] },
            ],
          },
          match: null,
          advice: null,
        },
        { ...input, description },
      ).understanding?.requiredSkills[0]?.evidence[0];
    expect(parse(input.description, '研究视频/图片', '全角/反斜杠')).toEqual({
      field: 'description',
      quote: input.description,
    });
    expect(parse('前文。扎实的 java 编程基础。', '扎实的', '编程基础')?.quote).toBe(
      '扎实的 java 编程基础',
    );
    expect(parse('熟悉 Redis', 'Redis', 'Redis')?.quote).toBe('Redis');
    expect(parse('Spring\u00a0Boot', 'Spring Boot', 'Spring Boot')?.quote).toBe('Spring\u00a0Boot');
    expect(parse('熟悉 Spring\u00a0Boot 者优先', 'Spring', '者优先')?.quote).toBe(
      'Spring\u00a0Boot 者优先',
    );
    expect(parse('甲' + '中'.repeat(240) + '甲乙', '甲', '乙')?.quote).toBe('甲乙');
    expect(parse('首尾首', '首', '尾')?.quote).toBe('首尾');
    expect(parse('首' + '中'.repeat(238) + '尾', '首', '尾')?.quote).toHaveLength(240);
    for (const [description, prefix, suffix, reason] of [
      ['甲乙', '丙', '乙', '前缀未找到'],
      ['甲乙', '甲', '丙', '后缀未找到'],
      ['乙甲', '甲', '乙', '首尾顺序'],
      ['甲乙丙', '甲乙', '乙丙', '首尾顺序'],
      ['甲甲乙', '甲', '乙', '匹配到多个范围'],
      ['甲乙乙', '甲', '乙', '匹配到多个范围'],
      ['Java Java', 'Java', 'Java', '匹配到多个范围'],
      ['A B、A\u00a0B', 'A B', 'A B', '匹配到多个范围'],
      ['A  B', 'A B', 'A B', '前缀未找到'],
      ['甲' + '中'.repeat(239) + '乙', '甲', '乙', '范围超过 240'],
    ] as const) {
      expect(() => parse(description, prefix, suffix)).toThrow('1 处引用' + reason);
    }
    const duplicate = { field: 'description', prefix: 'Java', suffix: 'Java' };
    expect(() =>
      parseJobAnalysisOutput(
        {
          understanding: {
            ...facts,
            requiredSkills: [{ value: 'Java', evidence: Array(9).fill(duplicate) }],
            domains: [{ value: '数据', evidence: [{ ...duplicate, prefix: '数据' }] }],
          },
          match: null,
          advice: null,
        },
        { ...input, description: 'Java Java' },
      ),
    ).toThrow(/^9 处引用匹配到多个范围，1 处引用前缀未找到$/);
  });

  it('rejects additional match fields instead of silently dropping them', () => {
    const input = {
      title: '工程师',
      description: '开发平台',
      experienceText: null,
      educationText: null,
      recruitmentCategory: 'social' as const,
      profile: buildProfileSnapshot(makeCandidateProfile()),
      outputs: { understanding: true, match: true, advice: false },
      instructions: '按开关生成',
    };
    expect(() =>
      parseJobAnalysisOutput(
        {
          understanding: facts,
          match: { score: 80, reasons: ['方向匹配'], dimensions: [] },
          advice: null,
        },
        input,
      ),
    ).toThrow();
    expect(jobAnalysisAgentDefinition.systemPrompt).toContain('match 开启时仅允许 score');
    expect(jobAnalysisAgentDefinition.systemPrompt).toContain('advice 对象内部严格输出');
  });
  assertExamples([false, true])('validates score=%s with both advice switch values', (score) => {
    for (const advice of [false, true]) {
      const input = {
        title: '工程师',
        description: '开发平台',
        experienceText: null,
        educationText: null,
        recruitmentCategory: 'social' as const,
        profile: buildProfileSnapshot(makeCandidateProfile()),
        outputs: { understanding: score || advice, match: score, advice },
        instructions: '按开关生成',
      };
      const output = {
        understanding: score || advice ? facts : null,
        match: score ? { score: 80, reasons: ['方向匹配'] } : null,
        advice: advice ? { highlights: [], gaps: [], preparation: ['准备项目案例'] } : null,
      };
      expect(parseJobAnalysisOutput(output, input)).toEqual(output);
      expect(() =>
        parseJobAnalysisOutput(
          { ...output, advice: advice ? null : { highlights: [], gaps: [], preparation: [] } },
          input,
        ),
      ).toThrow();
      if (score || advice)
        expect(() =>
          parseJobAnalysisOutput(
            {
              ...output,
              understanding: {
                ...facts,
                requiredSkills: [
                  {
                    value: 'Python',
                    evidence: [{ field: 'description', prefix: 'Python', suffix: 'Python' }],
                  },
                ],
              },
            },
            input,
          ),
        ).toThrow('1 处引用前缀未找到');
    }
    expect(jobAnalysisAgentDefinition.key).toBe('job-analysis');
    expect(jobAnalysisAgentDefinition.toolIds).toEqual([]);
  });
});
