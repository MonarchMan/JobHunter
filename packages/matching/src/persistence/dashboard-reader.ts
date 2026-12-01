import { matchMetadataSql } from './metadata-sql.js';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import type { ProfileIdentityReader } from '@jobhunter/user/contracts';
import type { RecruitmentDashboardReader } from '@jobhunter/recruitment/contracts/dashboard';
import type { MatchingDashboardSnapshot } from '../contracts/dashboard.js';
import { scoreComponentSchema } from '../model.js';

/** 仅查询匹配结果表，通过公开快照关联招聘事实与当前画像。 */
export class SqliteMatchingDashboardReader {
  public constructor(
    private readonly client: Database.Database,
    private readonly profiles: ProfileIdentityReader,
    private readonly now: () => number = Date.now,
  ) {}

  public snapshot(
    recruitment: Pick<RecruitmentDashboardReader, 'candidates' | 'displayJobs'>,
  ): MatchingDashboardSnapshot {
    // 1、读取当前画像身份和匹配记录，以输入修订身份判断结果是否仍然有效。
    const profileIds = this.profiles.currentVersionIds();
    const rows = z
      .array(
        z.object({
          id: z.string(),
          revisionId: z.string(),
          profileId: z.string(),
          filterStatus: z.string(),
          score: z.number(),
          createdAt: z.number(),
        }),
      )
      .parse(
        this.client
          .prepare(
            `SELECT id, job_revision_id AS revisionId, profile_version_id AS profileId, filter_status AS filterStatus, total_score AS score, created_at AS createdAt FROM ${matchMetadataSql} WHERE profile_version_id IN (SELECT value FROM json_each(?))`,
          )
          .all(JSON.stringify(profileIds)),
      );
    const cutoff = this.now() - 7 * 24 * 60 * 60 * 1000;
    // 1.a、用修订身份索引当前画像的评分，同一修订保留所有画像及排除记录。
    const byRevision = new Map<string, typeof rows>();
    for (const row of rows) {
      const group = byRevision.get(row.revisionId);
      if (group) group.push(row);
      else byRevision.set(row.revisionId, [row]);
    }
    const limit = 5;
    const jobs = recruitment.candidates([...byRevision.keys()], cutoff, limit);
    const current = jobs.flatMap((job) =>
      (byRevision.get(job.latestRevisionId) ?? [])
        .filter((row) => row.filterStatus !== 'excluded')
        .map((match) => ({ job, match })),
    );
    const recent = current
      .filter(
        ({ job, match }) =>
          job.status === 'active' && job.firstSeenAt >= cutoff && match.score >= 80,
      )
      .sort((a, b) => b.match.score - a.match.score || b.job.firstSeenAt - a.job.firstSeenAt);
    // 2、保留原首页的画像与结果关联语义；无当前画像或无匹配记录也可展示新职位。
    const candidates = jobs
      .filter(
        (job) => job.status === 'active' && (job.firstSeenAt >= cutoff || job.updatedAt >= cutoff),
      )
      .flatMap((job) =>
        (profileIds.length ? profileIds : [null]).flatMap((profileId) => {
          const matches = (byRevision.get(job.latestRevisionId) ?? []).filter(
            (row) => row.profileId === profileId,
          );
          return (matches.length ? matches : [null])
            .filter((match) => match?.filterStatus !== 'excluded')
            .map((match) => ({ job, match }));
        }),
      )
      .sort(
        (a, b) =>
          (b.match?.score ?? 0) - (a.match?.score ?? 0) ||
          b.job.firstSeenAt - a.job.firstSeenAt ||
          b.job.updatedAt - a.job.updatedAt,
      )
      .slice(0, limit);
    // 2.a、卡片与行动提示共用一次展示查询，评分解释只读取入选职位的最佳记录。
    const top = recent[0];
    const ids = new Set(candidates.map(({ job }) => job.id));
    if (top) ids.add(top.job.id);
    const details = new Map(recruitment.displayJobs([...ids]).map((job) => [job.id, job]));
    const readComponents = this.client
      .prepare(`SELECT components_json FROM ${matchMetadataSql} WHERE id=?`)
      .pluck();
    const labels: Record<string, string> = {
      experience: '经验匹配',
      skills: '技能匹配',
      location: '地点偏好',
      industry: '行业匹配',
      role: '岗位匹配',
    };
    // 3、将已校验评分转换为有限展示原因；损坏的历史原因继续按空列表展示。
    const highlightJobs = candidates.map(({ job, match }) => {
      const best = (byRevision.get(job.latestRevisionId) ?? [])
        .filter((row) => row.filterStatus !== 'excluded')
        .sort(
          (a, b) => b.score - a.score || b.createdAt - a.createdAt || b.id.localeCompare(a.id),
        )[0];
      const detail = details.get(job.id);
      if (!detail) throw new Error('工作台快照缺少入选职位');
      const parsed = best
        ? z
            .array(scoreComponentSchema)
            .safeParse(JSON.parse(z.string().parse(readComponents.get(best.id))) as unknown)
        : null;
      return {
        id: job.id,
        companyName: detail.companyName,
        title: detail.title,
        locations: [...detail.locations],
        score: match?.score ?? null,
        matchReasons: parsed?.success
          ? parsed.data
              .filter((component) => component.score > 0)
              .sort((a, b) => b.score - a.score)
              .slice(0, 3)
              .map((component) => labels[component.dimension] ?? component.dimension)
          : [],
        publishedAt: detail.publishedAt ? new Date(detail.publishedAt).toISOString() : null,
        updatedAt: new Date(job.updatedAt).toISOString(),
        isNew: job.firstSeenAt >= cutoff,
      };
    });
    const topDetail = top && details.get(top.job.id);
    return {
      currentMatches: current.length,
      recentHighScoreCount: recent.length,
      topJob:
        top && topDetail
          ? {
              id: top.job.id,
              companyName: topDetail.companyName,
              title: topDetail.title,
              score: top.match.score,
            }
          : null,
      highlightJobs,
    };
  }
}
