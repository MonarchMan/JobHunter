import { matchMetadataSql } from './metadata-sql.js';
import type Database from 'better-sqlite3';
import type { ProfileVersionId } from '@jobhunter/common/domain';
import type {
  JobScoreRelation,
  JobScoreSnapshotReader,
} from '@jobhunter/recruitment/contracts/job-scores';
import { z } from 'zod';

// 列表翻页复用相同的边界校验，避免逐次装配数组及对象 Schema。
const id = z.uuidv7();
const contentIdsSchema = z.array(id).max(100);
const scoresSchema = z.array(
  z.object({ jobRevisionId: id, totalScore: z.number().min(0).max(100) }),
);

/** 只读取匹配模块拥有的评分记录，不查询招聘侧的职位或修订表。 */
export class SqliteJobScoreReader implements JobScoreSnapshotReader {
  public constructor(private readonly client: Database.Database) {}

  /** 提供按画像隔离的评分关系；数据库聚合，不把全部评分经 JavaScript 往返。 */
  public relation(profileVersionId: ProfileVersionId): JobScoreRelation {
    return {
      sql: `SELECT CAST(job_revision_id AS TEXT) AS content_id, MAX(total_score) AS score
            FROM ${matchMetadataSql} WHERE profile_version_id = ? GROUP BY content_id`,
      parameters: [id.parse(profileVersionId)],
    };
  }

  /** 按画像和当前页内容读取最高分；空集合不访问数据库。 */
  public scores(
    profileVersionId: ProfileVersionId,
    contentIds: readonly string[],
  ): ReturnType<JobScoreSnapshotReader['scores']> {
    const ids = contentIdsSchema.parse([...new Set(contentIds)]);
    if (ids.length === 0) return [];
    const profile = id.parse(profileVersionId);
    // 1、在数据库边界校验评分与修订身份，不返回模型输入或完整匹配结果。
    return scoresSchema.parse(
      this.client
        .prepare(
          `SELECT job_revision_id AS jobRevisionId, MAX(total_score) AS totalScore
             FROM ${matchMetadataSql}
             WHERE profile_version_id = ?
               AND job_revision_id IN (SELECT value FROM json_each(?))
             GROUP BY job_revision_id`,
        )
        .all(profile, JSON.stringify(ids)),
    );
  }
}
