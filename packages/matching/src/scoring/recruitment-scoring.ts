import {
  canonicalJobFamilies,
  canonicalizeJobTaxonomy,
  jobDirections,
  normalizeJobTaxonomy,
  type JobTaxonomy,
  type NormalizedJob,
} from '@jobhunter/recruitment/contracts/domain';
import type { MatchingEvidence, ScoreComponent } from '../model.js';

/** 沿用职位筛选使用的入库分类。只有缺失有效一级时，才从职位文本推断。 */
function storedOrInferredRole(job: NormalizedJob): JobTaxonomy {
  const jobFamily = canonicalJobFamilies.find((name) => name === job.jobFamily);
  if (!jobFamily) return canonicalizeJobTaxonomy(job);
  // 未记录细分或父类不一致时只比较大类，避免新规则悄然改写历史职位的评分语义。
  const direction = jobDirections.find(
    (item) => item.family === jobFamily && item.name === job.jobSubfamily,
  );
  return { jobFamily, jobSubfamily: direction?.name ?? null };
}

/** 用已确定的分类比较意向方向，不把同类下未细分的职位判成方向冲突。 */
function compareDirections(
  targets: readonly string[],
  subfamily: string | null,
  { jobFamily: family, jobSubfamily: sub }: JobTaxonomy,
): number | null {
  if (family === '其他' || targets.length === 0) return null;
  const taxonomies = targets
    .map((target) => normalizeJobTaxonomy(target))
    .filter((item) => item.jobFamily !== '其他');
  if (!taxonomies.length) return null;
  const selected = normalizeJobTaxonomy(subfamily);
  return Math.max(
    ...taxonomies.map((taxonomy) => {
      if (taxonomy.jobFamily !== family) return 0;
      const desiredSub =
        selected.jobFamily === family ? selected.jobSubfamily : taxonomy.jobSubfamily;
      return desiredSub && sub ? (desiredSub === sub ? 1 : 0.4) : 0.7;
    }),
  );
}

/** 公开的岗位方向比例与规则评分采用相同的分类和比较方式。 */
export function roleRatio(
  targets: readonly string[],
  subfamily: string | null,
  job: NormalizedJob,
): number | null {
  return compareDirections(targets, subfamily, storedOrInferredRole(job));
}

/** 一次判定岗位分类，规则分项与展示依据共同使用该结果。 */
export function compareJobRole(
  targets: readonly string[],
  subfamily: string | null,
  job: NormalizedJob,
): { ratio: number | null; evidence: MatchingEvidence } {
  const role = storedOrInferredRole(job);
  const label = [role.jobFamily, role.jobSubfamily, job.title].filter(Boolean).join(' ');
  return {
    ratio: compareDirections(targets, subfamily, role),
    evidence: {
      source: 'job',
      path: role.jobFamily === job.jobFamily ? '/jobFamily' : '/title',
      summary: `职位方向：${label}`.slice(0, 300),
    },
  };
}

/** 根据快照的分项证据计算完整度；没有记录证据状态时不猜测。 */
export function matchEvidenceCoverage(components: readonly ScoreComponent[]): number | null {
  if (!components.length || components.some((item) => item.evidenceStatus === undefined))
    return null;
  const applicable = components.filter((item) => item.evidenceStatus !== 'not_applicable');
  const total = applicable.reduce((sum, item) => sum + item.maximumScore, 0);
  return total === 0
    ? 0
    : Math.round(
        (applicable.reduce(
          (sum, item) =>
            sum +
            (item.maximumScore *
              (item.evidenceCoverage ?? (item.evidenceStatus === 'known' ? 100 : 0))) /
              100,
          0,
        ) /
          total) *
          100,
      );
}
