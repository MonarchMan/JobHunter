import { matchMetadataSql, adviceMetadataSql } from './metadata-sql.js';
import type { JobHistoryReader } from '@jobhunter/recruitment/contracts/job-history';
import type { CandidateProfileReader } from '@jobhunter/user/contracts';
import type { TaskRelationStatusReader } from '@jobhunter/common/tasks';
import type { WebJobDetail } from '@jobhunter/matching/contracts/web';
import type { WebJobTrace, WebJobTraceRepository } from '../application/web-job-detail-service.js';
import { parseStoredJobAdvice } from '../contracts/job-advice.js';
import { ruleOutcomeSchema, scoreComponentSchema } from '../model.js';
import type Database from 'better-sqlite3';
import { z } from 'zod';

/** 数据库查询结果对应的行结构。 */
interface MatchRow {
  readonly id: string;
  readonly profile_version_id: string;
  readonly filter_status: 'eligible' | 'excluded' | 'uncertain';
  readonly total_score: number;
  readonly components_json: string;
  readonly risks_json: string;
  readonly created_at: number;
  readonly advice_json: string | null;
  readonly advice_task_status: string | null;
}

/** 执行数据库结果的解析、转换或持久化辅助逻辑。 */
function advice(
  row: Pick<MatchRow, 'advice_json' | 'advice_task_status'>,
): WebJobDetail['matches'][number]['advice'] {
  if (row.advice_json) {
    try {
      return {
        status: 'available',
        content: parseStoredJobAdvice(JSON.parse(row.advice_json) as unknown),
      };
    } catch (error) {
      // 历史建议解析失败仅影响建议模块，职位正文与评分继续可用。
      if (error instanceof z.ZodError || error instanceof SyntaxError) return { status: 'failed' };
      throw error;
    }
  }
  if (row.advice_task_status === 'pending' || row.advice_task_status === 'running')
    return { status: 'pending' };
  if (row.advice_task_status === 'failed') return { status: 'failed' };
  return { status: 'not_requested' };
}

/** 查询职位修订、匹配结果与建议的可追溯链路。 */
export class SqliteWebJobTraceRepository implements WebJobTraceRepository {
  readonly #client: Database.Database;

  public constructor(
    client: Database.Database,
    private readonly history: JobHistoryReader,
    private readonly profiles: CandidateProfileReader,
    private readonly taskStatus: TaskRelationStatusReader,
  ) {
    this.#client = client;
  }

  /** 只返回该职位当前内容和生效画像对应的评分及建议。 */
  public get(jobId: string): WebJobTrace {
    // 1、通过所有者的公开只读端口取得最新职位修订和当前画像身份。
    const revisions = this.history.revisions(jobId);
    const profileIds = this.profiles.listProfiles().flatMap((profile) => {
      const version = this.profiles.getCurrentVersion(profile.id);
      return version ? [version.id] : [];
    });
    const revisionId = revisions[0]?.id;
    if (!revisionId || !profileIds.length)
      return { revisions: [...revisions], matches: [], standaloneAdvice: null };
    // 2、每个职位每类元数据至多一条。先按唯一索引定位，再校验内容、画像和建议关联。
    const profiles = JSON.stringify(profileIds);
    const matches = this.#client
      .prepare(
        `SELECT mr.id, mr.profile_version_id, mr.filter_status, mr.total_score, mr.components_json,
                mr.risks_json, mr.created_at, ma.result_json AS advice_json
         FROM ${matchMetadataSql} mr
         LEFT JOIN ${adviceMetadataSql} ma ON ma.job_id = mr.job_id AND ma.match_result_id = mr.id
         WHERE mr.job_id = ? AND mr.job_revision_id = ?
           AND mr.profile_version_id IN (SELECT value FROM json_each(?))`,
      )
      .all(jobId, revisionId, profiles) as Omit<MatchRow, 'advice_task_status'>[];
    // 3、无关联评分的建议也须限定在当前职位，避免扫描其他职位的建议正文。
    const standalone = this.#client
      .prepare(
        `SELECT result_json AS advice_json FROM ${adviceMetadataSql}
         WHERE job_id = ? AND match_result_id IS NULL AND job_revision_id = ?
           AND profile_version_id IN (SELECT value FROM json_each(?))`,
      )
      .get(jobId, revisionId, profiles) as Pick<MatchRow, 'advice_json'> | undefined;
    const standaloneAdvice = standalone
      ? advice({ ...standalone, advice_task_status: null })
      : null;
    return {
      revisions: [...revisions],
      standaloneAdvice: standaloneAdvice?.status === 'available' ? standaloneAdvice.content : null,
      matches: matches.map((row) => ({
        id: row.id,
        profileVersionId: row.profile_version_id,
        filterStatus: row.filter_status,
        totalScore: row.total_score,
        components: z.array(scoreComponentSchema).parse(JSON.parse(row.components_json) as unknown),
        ruleOutcomes: z.array(ruleOutcomeSchema).parse(JSON.parse(row.risks_json) as unknown),
        createdAt: new Date(row.created_at).toISOString(),
        advice: advice({
          ...row,
          advice_task_status: row.advice_json
            ? null
            : this.taskStatus.latest('match.score-job', 'jobRevisionId', revisionId),
        }),
      })),
    };
  }
}
