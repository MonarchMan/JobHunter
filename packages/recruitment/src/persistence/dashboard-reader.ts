import { scanTaskProjection } from './scan-task-sql.js';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import type {
  DashboardJobDisplay,
  DashboardJobSnapshot,
  RecruitmentDashboardReader,
  RecruitmentDashboardSnapshot,
} from '../contracts/dashboard.js';

/** 仅访问招聘模块的职位、公司、来源与同步表。 */
export class SqliteRecruitmentDashboardReader implements RecruitmentDashboardReader {
  public constructor(private readonly client: Database.Database) {}

  public snapshot(): RecruitmentDashboardSnapshot {
    // 1、在数据库内汇总状态，避免为计数读取职位正文和地点。
    const count = (sql: string): number => Number(this.client.prepare(sql).pluck().get());
    const latest = z
      .object({ sourceName: z.string(), status: z.string(), finishedAt: z.number() })
      .optional()
      .parse(
        this.client
          .prepare(
            `SELECT c.name AS sourceName, sr.status, sr.finished_at AS finishedAt FROM ${scanTaskProjection} sr JOIN job_sources js ON js.id=sr.source_id JOIN companies c ON c.id=js.company_id WHERE sr.finished_at IS NOT NULL ORDER BY sr.finished_at DESC, sr.id DESC LIMIT 1`,
          )
          .get(),
      );
    return {
      activeJobs: count("SELECT count(*) FROM jobs WHERE status='active'"),
      sources: {
        healthy: count(
          "SELECT count(*) FROM job_sources WHERE enabled=1 AND health_status='healthy'",
        ),
        total: count('SELECT count(*) FROM job_sources WHERE enabled=1'),
      },
      latestSync: latest
        ? { ...latest, finishedAt: new Date(latest.finishedAt).toISOString() }
        : null,
    };
  }
  /** 有评分的修订全部参与计数；未评分职位分数相同，只需读取最新的有限候选。 */
  public candidates(
    revisions: readonly string[],
    cutoff: number,
    limit: number,
  ): DashboardJobSnapshot[] {
    // 1、排除过期修订，并按原始行顺序交付，以维持同分同时间时的稳定顺序。
    const rows = this.client
      .prepare(
        `WITH scored(id) AS (SELECT value FROM json_each(@ids)),
      fallback AS (SELECT rowid FROM jobs WHERE status='active' AND content_id IS NOT NULL
        AND (first_seen_at >= @cutoff OR updated_at >= @cutoff) AND content_id NOT IN scored
        ORDER BY first_seen_at DESC, updated_at DESC, rowid LIMIT @limit)
      SELECT id, content_id AS latestRevisionId, status, first_seen_at AS firstSeenAt, updated_at AS updatedAt
      FROM jobs WHERE content_id IN scored OR rowid IN fallback ORDER BY rowid`,
      )
      .all({ ids: JSON.stringify(revisions), cutoff, limit });
    return z
      .array(
        z.object({
          id: z.string(),
          latestRevisionId: z.string(),
          status: z.string(),
          firstSeenAt: z.number(),
          updatedAt: z.number(),
        }),
      )
      .parse(rows);
  }

  /** 对入选卡片批量补齐展示字段，避免逐职位读取公司或解析地点。 */
  public displayJobs(ids: readonly string[]): DashboardJobDisplay[] {
    // 1、按职位主键读取入选记录，并在仓储边界校验地点数组。
    const rows = this.client
      .prepare(
        `SELECT j.id,c.name AS companyName,j.title,j.locations_json AS locations,j.published_at AS publishedAt
      FROM jobs j JOIN companies c ON c.id=j.company_id WHERE j.id IN (SELECT value FROM json_each(?))`,
      )
      .all(JSON.stringify(ids));
    return z
      .array(
        z.object({
          id: z.string(),
          companyName: z.string(),
          title: z.string(),
          locations: z
            .string()
            .transform((value) => z.array(z.string()).parse(JSON.parse(value) as unknown)),
          publishedAt: z.number().nullable(),
        }),
      )
      .parse(rows);
  }
}
