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
    recruitment: Pick<RecruitmentDashboardReader, 'jobFactsSql' | 'displayJobs'>,
  ): MatchingDashboardSnapshot {
    // 1、在同一个只读快照内关联当前内容与当前画像。历史匹配只参与计数，不向 JS 传输明细。
    const profileIds = this.profiles.currentVersionIds();
    const cutoff = this.now() - 7 * 24 * 60 * 60 * 1000;
    const parameters = { profiles: JSON.stringify(profileIds), cutoff };
    // 单画像可沿分数索引直接读取高分段，多个画像仍需全局比较。
    const profileFilter =
      profileIds.length === 1
        ? "= json_extract(@profiles, '$[0]')"
        : 'IN (SELECT value FROM json_each(@profiles))';
    const currentScores = `FROM ${matchMetadataSql} m
      JOIN (${recruitment.jobFactsSql}) j ON j.content_id=m.job_revision_id
      WHERE m.profile_version_id ${profileFilter}`;
    const matched = `${currentScores} AND m.filter_status <> 'excluded'`;
    const recent = "j.status='active' AND j.first_seen_at>=@cutoff AND m.total_score>=80";
    const counts = z.object({ currentMatches: z.number(), recentHighScoreCount: z.number() }).parse(
      this.client
        .prepare(
          `SELECT COUNT(*) AS currentMatches,
        COUNT(*) FILTER (WHERE ${recent}) AS recentHighScoreCount ${matched}`,
        )
        .get(parameters),
    );
    // 1.a、行动提示只考虑新发现的高分职位，不能从还包含近期更新职位的卡片反推。
    const top = counts.recentHighScoreCount
      ? z.object({ id: z.string(), score: z.number() }).parse(
          this.client
            .prepare(
              `SELECT j.id, m.total_score AS score ${matched} AND ${recent}
            ORDER BY score DESC, j.first_seen_at DESC, j.position LIMIT 1`,
            )
            .get(parameters),
        )
      : null;

    // 2、单画像先从已有评分取前五名。正分已满时，零分和未评分职位都不可能入选。
    const ranked =
      profileIds.length === 1 && counts.currentMatches >= 5
        ? this.client
            .prepare(
              `SELECT j.id, j.content_id AS revisionId, j.first_seen_at AS firstSeenAt,
                j.updated_at AS updatedAt, m.total_score AS score ${currentScores}
              AND m.filter_status IS NOT 'excluded' AND m.total_score > 0
              AND j.status='active' AND (j.first_seen_at>=@cutoff OR j.updated_at>=@cutoff)
              ORDER BY score DESC, firstSeenAt DESC, updatedAt DESC, j.position LIMIT 5`,
            )
            .all(parameters)
        : [];
    // 2.a、不足五条时按原顺序混排零分和未评分职位，多画像仍逐画像排除。
    // JSON 表达式没有列亲和性，+ 去掉内容列的 TEXT 亲和性，允许使用复合索引的第二列。
    const candidates = z
      .array(
        z.object({
          id: z.string(),
          revisionId: z.string(),
          firstSeenAt: z.number(),
          updatedAt: z.number(),
          score: z.number().nullable(),
        }),
      )
      .parse(
        ranked.length === 5
          ? ranked
          : !profileIds.length
            ? this.client
                .prepare(
                  `
      SELECT id, content_id AS revisionId, first_seen_at AS firstSeenAt, updated_at AS updatedAt,
        NULL AS score FROM (${recruitment.jobFactsSql})
      WHERE status='active' AND (first_seen_at>=@cutoff OR updated_at>=@cutoff)
      ORDER BY firstSeenAt DESC, updatedAt DESC, position LIMIT 5`,
                )
                .all({ cutoff })
            : this.client
                .prepare(
                  `
      SELECT j.id, j.content_id AS revisionId, j.first_seen_at AS firstSeenAt,
        j.updated_at AS updatedAt, json_extract(m.value,'$.total_score') AS score
      FROM (${recruitment.jobFactsSql}) j
      CROSS JOIN json_each(@profiles) p
      LEFT JOIN job_metadata m INDEXED BY job_metadata_profile_content_idx
        ON m.name='match_result' AND json_extract(m.value,'$.profile_version_id')=p.value
          AND json_extract(m.value,'$.content_id')=+j.content_id
      WHERE j.status='active' AND (j.first_seen_at>=@cutoff OR j.updated_at>=@cutoff)
        AND json_extract(m.value,'$.filter_status') IS NOT 'excluded'
      ORDER BY COALESCE(score,0) DESC, firstSeenAt DESC, updatedAt DESC, j.position, p.key
      LIMIT 5`,
                )
                .all(parameters),
      );
    const ids = new Set(candidates.map((job) => job.id));
    if (top) ids.add(top.id);
    const details = new Map(recruitment.displayJobs([...ids]).map((job) => [job.id, job]));
    const readComponents = this.client
      .prepare(
        `SELECT components_json FROM ${matchMetadataSql}
        WHERE job_revision_id=? AND profile_version_id IN (SELECT value FROM json_each(?))
          AND filter_status <> 'excluded'
        ORDER BY total_score DESC, created_at DESC, id DESC LIMIT 1`,
      )
      .pluck();
    const labels: Record<string, string> = {
      experience: '经验匹配',
      skills: '技能匹配',
      location: '地点偏好',
      industry: '行业匹配',
      role: '岗位匹配',
    };
    // 3、将已校验评分转换为有限展示原因；损坏的历史原因继续按空列表展示。
    const highlightJobs = candidates.map((job) => {
      const detail = details.get(job.id);
      if (!detail) throw new Error('工作台快照缺少入选职位');
      const components =
        job.score === null && profileIds.length <= 1
          ? undefined
          : readComponents.get(job.revisionId, parameters.profiles);
      const parsed =
        components === undefined
          ? null
          : z
              .array(scoreComponentSchema)
              .safeParse(JSON.parse(z.string().parse(components)) as unknown);
      return {
        id: job.id,
        companyName: detail.companyName,
        title: detail.title,
        locations: [...detail.locations],
        score: job.score,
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
    const topDetail = top && details.get(top.id);
    return {
      ...counts,
      topJob:
        top && topDetail
          ? {
              id: top.id,
              companyName: topDetail.companyName,
              title: topDetail.title,
              score: top.score,
            }
          : null,
      highlightJobs,
    };
  }
}
