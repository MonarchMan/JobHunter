import {
  communityQuestionFingerprint,
  type CommunityResearchBundle,
} from '../domain/interview/community-research.js';

/** 按采集批次合并已核验的题目，优先保留首轮成果并遵守冻结简报的数量上限。 */
export function mergeResearchFindings(
  batches: readonly (CommunityResearchBundle | null)[],
  maxSources: number,
  maxQuestionsPerSource: number,
): CommunityResearchBundle | null {
  const bundles = batches.filter((bundle) => bundle !== null);
  const first = bundles[0];
  if (!first) return null;
  const sources = new Map<string, CommunityResearchBundle['sources'][number]>();
  const experiences = new Map<string, CommunityResearchBundle['experiences'][number]>();
  const questionCounts = new Map<string, number>();
  const seenQuestions = new Set<string>();
  for (const bundle of bundles) {
    const metadata = new Map(bundle.sources.map((source) => [source.url, source]));
    for (const experience of bundle.experiences) {
      const url = experience.sourceUrl;
      if (!sources.has(url) && sources.size >= maxSources) continue;
      const key = JSON.stringify([
        url,
        experience.company,
        experience.role,
        experience.stage,
        experience.occurredAt,
      ]);
      const previous = experiences.get(key);
      if (!previous && experiences.size >= 100) continue;
      const source = metadata.get(url);
      if (!source) continue;
      const questions = previous?.questions ?? [];
      let count = questionCounts.get(url) ?? 0;
      for (const question of experience.questions) {
        if (count >= maxQuestionsPerSource) break;
        const fingerprint = communityQuestionFingerprint(question.text);
        if (seenQuestions.has(fingerprint)) continue;
        seenQuestions.add(fingerprint);
        questions.push(question);
        count++;
      }
      if (!questions.length) continue;
      questionCounts.set(url, count);
      if (!previous) experiences.set(key, { ...experience, questions });
      if (!sources.has(url)) sources.set(url, source);
    }
  }
  if (!experiences.size) return null;
  return {
    ...first,
    sources: [...sources.values()],
    experiences: [...experiences.values()],
    warnings: [...new Set(bundles.flatMap((bundle) => bundle.warnings))].slice(0, 50),
  };
}
