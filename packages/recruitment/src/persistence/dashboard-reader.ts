import { scanTaskProjection } from './scan-task-sql.js';
import { taskNeedsAttention } from './task-diagnostic-sql.js';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import type {
  DashboardJobDisplay,
  RecruitmentDashboardReader,
  RecruitmentDashboardSnapshot,
} from '../contracts/dashboard.js';

/** 读取招聘首页的职位、来源及任务诊断摘要。 */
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

  /** 对给定自然日计数，沿用诊断列表的失败和警告口径。 */
  public countAttentionTasks(since: number, before: number): number {
    return Number(
      this.client
        .prepare(
          `SELECT count(*) FROM tasks task_entries
       WHERE created_at >= ? AND created_at < ? AND ${taskNeedsAttention}`,
        )
        .pluck()
        .get(since, before),
    );
  }

  /** 仅公开排名和计数所需的字段。rowid 用于分数与时间相同的稳定排序。 */
  public readonly jobFactsSql = `SELECT id, content_id, status, first_seen_at, updated_at, rowid AS position
    FROM jobs WHERE content_id IS NOT NULL`;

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
