import {
  platformProgressSchema,
  type PlatformProgress,
} from '../platform/application/platform-progress.js';
import {
  platformCheckpointSchema,
  type PlatformCheckpoint,
} from '../platform/application/platform-checkpoint.js';
import type { PlatformRepository } from '../platform/application/platforms.js';
import type { PlatformPageTask } from '../platform/application/web-platforms.js';
import { recordPlatformCacheMiss } from '../platform/application/platform-metrics.js';
import { platformCommandSchema } from '../platform/contracts/commands.js';
import {
  platformDefinitions,
  type PlatformCandidate,
  type PlatformDetailEvidence,
  type PlatformProviderKey,
} from '@jobhunter/recruitment/platform-contracts';
import {
  contentHash,
  parseId,
  SystemIdGenerator,
  utcInstant,
  type ContentHash,
} from '@jobhunter/common/domain';
import {
  decideJobMerge,
  normalizeJobTaxonomy,
  parseNormalizedJob,
} from '@jobhunter/recruitment/domain';
import type Database from 'better-sqlite3';
import { SqliteJobRepository } from '@jobhunter/recruitment/persistence/job-repository';
import { isJobDetailFresh } from '../domain/job/detail-freshness.js';
import { SqliteSyncRepository } from './sync-repository.js';

/** 已经核对平台、列表和内容修订的正式职位及原始获取时间。 */
interface CachedDetailRow {
  readonly id: string;
  readonly content_id: string;
  readonly external_company_id: string;
  readonly description: string;
  readonly fetched_at: number;
}

/** 仅摘要公开列表字段和经平台核验的证据，不保留内部编号、会话或重复正文。 */
function listHash(
  provider: PlatformProviderKey,
  candidate: PlatformCandidate,
  evidence: PlatformDetailEvidence,
  now: number,
): ContentHash | null {
  const { internalId, updatedAt, inline } = evidence;
  if (
    provider === '51job' ||
    inline ||
    !candidate.externalJobId.trim() ||
    (!candidate.externalCompanyId.trim() &&
      !(provider === 'liepin' && candidate.externalCompanyId === '' && candidate.company.trim())) ||
    (provider === 'liepin' && !/^[1-9]\d*$/.test(internalId ?? '')) ||
    (updatedAt !== undefined &&
      (!Number.isSafeInteger(updatedAt) || updatedAt <= 0 || updatedAt > now))
  )
    return null;
  return contentHash({
    provider,
    externalJobId: candidate.externalJobId,
    externalCompanyId: candidate.externalCompanyId,
    title: candidate.title,
    company: candidate.company,
    city: candidate.city,
    salary: candidate.salary,
    experience: candidate.experience,
    education: candidate.education,
    sourceUrl: candidate.sourceUrl,
    internalId,
    updatedAt,
  });
}

/** 平台事务仓储；不创建伪官网公司、逻辑渠道或同步运行。 */
export class SqlitePlatformRepository implements PlatformRepository {
  readonly #ids = new SystemIdGenerator();
  readonly #jobs: SqliteJobRepository;
  readonly #sync: SqliteSyncRepository;
  readonly #statements = new Map<string, Database.Statement>();
  public constructor(
    private readonly client: Database.Database,
    private readonly providerKey: PlatformProviderKey = 'boss',
  ) {
    this.#jobs = new SqliteJobRepository(client);
    this.#sync = new SqliteSyncRepository(client);
  }

  /** 仅缓存本仓储固定的高频 SQL。每次执行重新绑定任务和代次，不保留查询结果。 */
  #statement(sql: string): Database.Statement {
    let statement = this.#statements.get(sql);
    if (!statement) {
      statement = this.client.prepare(sql);
      this.#statements.set(sql, statement);
    }
    return statement;
  }

  /** 页面状态只含代次和结果，不保存或返回认证数据。 */
  public snapshot(): { generation: number; status: string } | null {
    return (
      (this.client
        .prepare('SELECT generation,status FROM platform_connections WHERE provider_key=?')
        .get(this.providerKey) as { generation: number; status: string } | undefined) ?? null
    );
  }

  /** 先选活动任务，否则只取最新记录。仅手动中断的根任务可以提供恢复命令。 */
  public latestPageTask(): PlatformPageTask | null {
    const row = this.#statement(
      `SELECT id,status,
         CASE WHEN status IN ('failed','cancelled') AND parent_task_id IS NULL
           AND idempotency_key NOT LIKE 'schedule:%' AND json_valid(private_state)
           THEN private_state END AS command,
         CASE WHEN json_valid(public_state) THEN
           json_remove(public_state,'$.candidates','$.searchBatches','$.searchKeywords')
         END AS summary
       FROM tasks WHERE id=coalesce(
         (SELECT id FROM tasks WHERE task_type=? AND status IN ('pending','running')
          ORDER BY created_at DESC,id DESC LIMIT 1),
         (SELECT id FROM tasks WHERE task_type=? ORDER BY created_at DESC,id DESC LIMIT 1)
       )`,
    ).get(`platform.${this.providerKey}`, `platform.${this.providerKey}`) as
      | {
          id: string;
          status: PlatformPageTask['status'];
          command: string | null;
          summary: string | null;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      status: row.status,
      payload: row.command ? JSON.parse(row.command) : null,
      result: row.summary ? JSON.parse(row.summary) : null,
    };
  }

  /** 单条手动保存不覆盖当前批次汇总。只读取最近的一个成功批次。 */
  public previousPageBatch(generation: number): unknown {
    const row = this.#statement(
      `SELECT json_remove(public_state,'$.candidates','$.searchBatches','$.searchKeywords','$.progress') AS summary
       FROM tasks WHERE task_type=? AND status='succeeded' AND
         CASE WHEN json_valid(public_state) THEN json_extract(public_state,'$.generation')=?
           AND json_extract(public_state,'$.status')='available' ELSE 0 END
       ORDER BY created_at DESC,id DESC LIMIT 1`,
    ).get(`platform.${this.providerKey}`, generation) as { summary: string } | undefined;
    return row ? JSON.parse(row.summary) : null;
  }

  /** 连接代次持久化，但认证凭据从不进入数据库。 */
  public reset(now: number): number {
    this.client
      .prepare(
        `INSERT INTO platform_connections(provider_key,generation,status,updated_at) VALUES (?,1,'disconnected',?) ON CONFLICT(provider_key) DO UPDATE SET generation=generation+1,status='disconnected',updated_at=excluded.updated_at`,
      )
      .run(this.providerKey, now);
    const generation = this.generation();
    if (generation === null) throw new Error('Platform generation unavailable.');
    return generation;
  }

  /** 获取当前代次，未连接时返回空。 */
  public generation(): number | null {
    return (
      (
        this.#statement('SELECT generation FROM platform_connections WHERE provider_key=?').get(
          this.providerKey,
        ) as { generation: number } | undefined
      )?.generation ?? null
    );
  }

  /** 恢复只读取同平台最新一次人工获取的断点，不将历史请求参数交给新任务。 */
  public readCheckpoint(sourceTaskId: string, currentTaskId: string): PlatformCheckpoint | null {
    // 1、同一快照复核当前任务和历史任务。排序与任务列表一致，先取最新再检查状态，
    // 以免新操作成功、排队或缺少断点时错误退回更早的一轮。
    const row = this.client
      .prepare<unknown[], { private_state: string; checkpoint: string | null }>(
        `SELECT source.private_state, source.public_state -> '$.progress.checkpoint' AS checkpoint
         FROM tasks AS active JOIN tasks AS source ON source.task_type=active.task_type
         WHERE active.id=? AND active.task_type=? AND active.status='running'
           AND active.cancel_requested_at IS NULL AND active.parent_task_id IS NULL
           AND active.idempotency_key NOT GLOB 'schedule:*'
           AND source.id=? AND source.parent_task_id IS NULL
           AND source.idempotency_key NOT GLOB 'schedule:*'
           AND source.status IN ('failed','cancelled') AND source.created_at<=active.created_at
           AND source.id=(
             SELECT id FROM tasks WHERE task_type=active.task_type AND id<>active.id
             ORDER BY created_at DESC, id ASC LIMIT 1
           )
           AND json_valid(source.private_state) AND json_valid(source.public_state)`,
      )
      .get(currentTaskId, `platform.${this.providerKey}`, sourceTaskId);
    if (!row?.checkpoint) return null;
    // 2、历史请求也须符合本平台现有契约。损坏、手填搜索和非获取命令均不可恢复。
    const command = platformCommandSchema(this.providerKey).safeParse(
      JSON.parse(row.private_state),
    );
    if (!command.success || command.data.action !== 'acquire' || !command.data.profileSearch)
      return null;
    const checkpoint = platformCheckpointSchema.safeParse(JSON.parse(row.checkpoint));
    return checkpoint.success ? checkpoint.data : null;
  }

  /** 任务结果承载白名单进度；租约丢失或旧代次不能覆盖新状态。 */
  public recordProgress(
    taskId: string,
    generation: number,
    progress: PlatformProgress,
    now: number,
  ): void {
    // 1、只允许本平台运行中的当前任务；不保存原始异常和访问上下文。
    const safe = platformProgressSchema.parse(progress);
    const state = JSON.stringify({ generation, status: 'connected', progress: safe });
    this.#statement(
      `UPDATE tasks SET public_state=? WHERE id=? AND task_type=? AND status='running'
      AND lease_expires_at>? AND public_state IS NOT ?
      AND EXISTS (SELECT 1 FROM platform_connections WHERE provider_key=? AND generation=?)`,
    ).run(state, taskId, `platform.${this.providerKey}`, now, state, this.providerKey, generation);
  }

  /** 旧代次不能覆盖新连接状态。同一批内后续保存不重复改写相同状态及其变更时间。 */
  public setStatus(
    generation: number,
    status: Parameters<PlatformRepository['setStatus']>[1],
    now: number,
  ): void {
    this.#statement(
      'UPDATE platform_connections SET status=?,updated_at=? WHERE provider_key=? AND generation=? AND status<>?',
    ).run(status, now, this.providerKey, generation, status);
  }

  /** 独立观察只核对本平台本任务的已提交事实，不扫描其他平台或官网数据。 */
  public verifyObservedBatch(taskId: string, expected: number): boolean {
    // 1、保留正常观察／职位外键关联；重复保存和缺失下架语义分别检查。
    const counts = this.client
      .prepare(
        `SELECT count(*) AS count,
      coalesce(sum(CASE WHEN length(trim(j.description))=0 OR j.missing_count<>0 THEN 1 ELSE 0 END),0) AS invalid
      FROM job_observations o JOIN jobs j ON j.id=o.job_id JOIN job_sources s ON s.id=j.source_id
      WHERE o.platform_task_id=? AND s.source_kind='platform' AND s.provider_key=?`,
      )
      .get(taskId, this.providerKey) as { count: number; invalid: number };
    return counts.count === expected && counts.invalid === 0;
  }

  /** 与正式职位写入共用同一解析标识，规则变化时不能沿用旧证据。 */
  get #normalizerVersion(): string {
    return `${this.providerKey}-v1`;
  }

  /** 仅在写事务内调用，取消、租约过期或连接换代后连证据也不能修改。 */
  #assertWritable(generation: number, taskId: string, now: number): void {
    const writable = this.#statement(
      `SELECT 1 FROM tasks WHERE id=? AND task_type=? AND status='running'
         AND cancel_requested_at IS NULL AND lease_expires_at>?
         AND EXISTS (SELECT 1 FROM platform_connections WHERE provider_key=? AND generation=?)`,
    ).get(taskId, `platform.${this.providerKey}`, now, this.providerKey, generation);
    if (!writable) throw new Error('Platform task is no longer writable.');
  }

  /** 仅删除本平台、本职位的复用依据，保留已入库的正式内容和历史观察。 */
  #deleteEvidence(externalJobId: string): void {
    this.#statement('DELETE FROM source_job_details WHERE source_id=? AND external_job_id=?').run(
      platformDefinitions[this.providerKey].sourceId,
      externalJobId,
    );
  }

  /** 单条强制刷新在网络操作前清除旧证据，失败后也不能误用旧结果。 */
  public invalidateDetail(
    externalJobId: string,
    generation: number,
    taskId: string,
    now: number,
  ): void {
    this.client
      .transaction(() => {
        this.#assertWritable(generation, taskId, now);
        this.#deleteEvidence(externalJobId);
      })
      .immediate();
  }

  /** 观察、计数和当前条目清理一起提交，复用只推进观察时间，不刷新正文时效。 */
  #recordSaved(
    jobId: string,
    generation: number,
    taskId: string,
    now: number,
    reused: boolean,
  ): void {
    this.#statement('UPDATE jobs SET last_seen_at=max(last_seen_at,?) WHERE id=?').run(now, jobId);
    this.#statement(
      `UPDATE tasks SET public_state=json_set(
         json_remove(public_state,'$.progress.currentExternalJobId','$.progress.detailStartedAt'),
         '$.progress.saved',coalesce(json_extract(public_state,'$.progress.saved'),0)+1,
         '$.progress.processed',coalesce(json_extract(public_state,'$.progress.processed'),0)+1,
         '$.progress.reused',coalesce(json_extract(public_state,'$.progress.reused'),0)+?)
         WHERE id=? AND json_type(public_state,'$.progress')='object'`,
    ).run(reused ? 1 : 0, taskId);
    this.setStatus(generation, 'available', now);
  }

  /** 只复用与当前列表、公司身份和正式内容修订一致的有效详情。 */
  public reuseDetail(
    candidate: PlatformCandidate,
    evidence: PlatformDetailEvidence,
    generation: number,
    taskId: string,
    now: number,
  ): boolean | { externalCompanyId: string } {
    return this.client
      .transaction(() => {
        this.#assertWritable(generation, taskId, now);
        // 1、历史记录缺证据、职位已下架、公司映射或内容修订变化都需重取。
        const hash = listHash(this.providerKey, candidate, evidence, now);
        // 1.a、只有猎聘缺编号时才从此前核验过的详情引用读取公司编号。
        // 同时核对当前公司映射及修订，损坏的 JSON 或旧版无编号引用都不能作为证明。
        const cached =
          hash &&
          (this.#statement(
            `SELECT j.id, j.content_id, j.description, d.fetched_at, c.external_company_id
             FROM source_job_details d
             JOIN jobs j ON j.source_id=d.source_id AND j.external_job_id=d.external_job_id
             JOIN job_sources s ON s.id=j.source_id AND s.source_kind='platform' AND s.provider_key=@provider
             JOIN company_external_identities c ON c.company_id=j.company_id
               AND c.provider_key=s.provider_key AND c.external_company_id=CASE
                 WHEN @company<>'' THEN @company
                 WHEN json_valid(d.detail_json) THEN json_extract(d.detail_json,'$.externalCompanyId')
               END
             WHERE d.source_id=@source AND d.external_job_id=@job AND d.list_content_hash=@hash
               AND d.adapter_version=@version AND d.status='succeeded' AND j.content_id IS NOT NULL
               AND d.detail_json=CASE WHEN @company<>'' THEN json_object('revisionId',j.content_id)
                 ELSE json_object('externalCompanyId',c.external_company_id,'revisionId',j.content_id)
               END
               AND j.status='active' AND j.missing_count=0 AND j.closed_at IS NULL`,
          ).get({
            provider: this.providerKey,
            company: candidate.externalCompanyId,
            source: platformDefinitions[this.providerKey].sourceId,
            job: candidate.externalJobId,
            hash,
            version: this.#normalizerVersion,
          }) as CachedDetailRow | undefined);
        // 1.b、在网络请求前使旧证据失效，防止刷新失败后又命中上一份列表。
        if (
          !cached?.description.trim() ||
          !isJobDetailFresh(cached.fetched_at, now, evidence.updatedAt !== undefined)
        ) {
          this.#deleteEvidence(candidate.externalJobId);
          // 现有索引查询已验证映射、摘要和正式修订，未匹配时不额外查库猜测细因。
          if (!hash) recordPlatformCacheMiss('identity');
          else if (!cached) recordPlatformCacheMiss('unmatched');
          else if (!cached.description.trim()) recordPlatformCacheMiss('incomplete');
          else recordPlatformCacheMiss('expired');
          return false;
        }
        // 2、沿用原修订，只记一次本轮观察和复用进度。
        this.#jobs.recordObservation({
          jobId: parseId(cached.id, 'Job'),
          syncRunId: null,
          platformTaskId: taskId,
          jobRevisionId: parseId(cached.content_id, 'JobRevision'),
          observedAt: utcInstant(now),
        });
        this.#recordSaved(cached.id, generation, taskId, now, true);
        return candidate.externalCompanyId
          ? true
          : { externalCompanyId: cached.external_company_id };
      })
      .immediate();
  }

  /** 网络完成后原子保存公司身份、正式职位、修订和本次任务观察。 */
  public save(
    detail: Parameters<PlatformRepository['save']>[0],
    generation: number,
    taskId: string,
    now: number,
    candidate?: PlatformCandidate,
    evidence?: PlatformDetailEvidence,
  ): string {
    return this.client
      .transaction(() => {
        const { sourceId, baseUrl } = platformDefinitions[this.providerKey];
        // 1、取消、租约过期、连接替换均拒绝迟到提交。
        this.#assertWritable(generation, taskId, now);
        // 2、来源跨公司，不加入官网目录与计划；公司身份严格按平台 ID 隔离。
        this.#statement(
          `INSERT INTO job_sources(id,company_id,channel_id,slug,adapter_key,coverage_role,base_url,config_json,sync_policy_version,sync_policy_json,enabled,support_status,health_status,created_at,updated_at,source_kind,provider_key) VALUES (?,NULL,NULL,?,?,NULL,?,'{}','platform-v1','{}',0,'experimental','unknown',?,?,'platform',?) ON CONFLICT(id) DO NOTHING`,
        ).run(
          sourceId,
          `${this.providerKey}-recommend`,
          `${this.providerKey}.recommend`,
          baseUrl,
          now,
          now,
          this.providerKey,
        );
        let companyId = (
          this.#statement(
            'SELECT company_id FROM company_external_identities WHERE provider_key=? AND external_company_id=?',
          ).get(this.providerKey, detail.externalCompanyId) as { company_id: string } | undefined
        )?.company_id;
        if (!companyId) {
          companyId = this.#ids.generate();
          this.#statement(
            "INSERT INTO companies(id,slug,name,aliases_json,enabled,created_at,updated_at) VALUES (?,?,?,'[]',1,?,?)",
          ).run(
            companyId,
            `${this.providerKey}-${contentHash(detail.externalCompanyId)}`,
            detail.company,
            now,
            now,
          );
          this.#statement(
            'INSERT INTO company_external_identities(provider_key,external_company_id,company_id) VALUES (?,?,?)',
          ).run(this.providerKey, detail.externalCompanyId, companyId);
        }
        const current = this.#jobs.findCurrent({
          sourceId: parseId(sourceId, 'JobSource'),
          externalJobId: detail.externalJobId,
        });
        // 3、来源暂缺发布时间时保留上次已验证的值。
        const normalized = parseNormalizedJob({
          companyId,
          sourceId,
          externalJobId: detail.externalJobId,
          title: detail.title,
          department: null,
          // 平台没有统一职类字段。只归类已获取的职位，不改变关键词搜索或入库范围。
          ...normalizeJobTaxonomy(detail.title),
          // 平台未提供地点时保留空数组，领域中的每个地点都必须是非空文本。
          locations: detail.city.trim() ? [detail.city] : [],
          employmentType: null,
          recruitmentCategory: null,
          experienceText: detail.experience.trim() || null,
          educationText: detail.education.trim() || null,
          description: detail.description,
          detailUrl: detail.sourceUrl,
          applyUrl: detail.sourceUrl,
          publishedAt: detail.publishedAt ?? current?.normalized.publishedAt ?? null,
        });
        const decision = decideJobMerge(current, normalized);
        const jobId = current?.jobId ?? parseId(this.#ids.generate(), 'Job');
        const revisionId =
          decision.type === 'unchanged' && current ? current.revisionId : this.#ids.generate();
        if (decision.type === 'unchanged' && current)
          this.#jobs.recordObservation({
            jobId,
            syncRunId: null,
            platformTaskId: taskId,
            jobRevisionId: current.revisionId,
            observedAt: utcInstant(now),
          });
        else if (decision.type !== 'unchanged')
          this.#jobs.persistMutation({
            decision,
            jobId,
            revisionId,
            statusEventId: this.#ids.generate(),
            sourcePayloadHash: contentHash(normalized),
            sourceUrl: detail.sourceUrl,
            normalizerVersion: this.#normalizerVersion,
            syncRunId: null,
            platformTaskId: taskId,
            observedAt: utcInstant(now),
          });
        // 4、只在完整详情与原始列表身份一致时写入修订引用，单条刷新没有可比列表。
        const recovered =
          this.providerKey === 'liepin' &&
          candidate?.externalCompanyId === '' &&
          detail.companyVerifiedFromDetail === true &&
          /^[1-9]\d*$/.test(detail.externalCompanyId) &&
          detail.company === candidate.company &&
          detail.title === candidate.title &&
          detail.sourceUrl === candidate.sourceUrl;
        const hash =
          candidate?.externalJobId === detail.externalJobId &&
          (recovered ||
            (candidate.externalCompanyId &&
              candidate.externalCompanyId === detail.externalCompanyId)) &&
          listHash(this.providerKey, candidate, evidence ?? {}, now);
        if (hash)
          this.#sync.recordJobDetailSuccess({
            sourceId: normalized.sourceId,
            externalJobId: detail.externalJobId,
            listContentHash: hash,
            adapterVersion: this.#normalizerVersion,
            detail: recovered
              ? { externalCompanyId: detail.externalCompanyId, revisionId }
              : { revisionId },
            fetchedAt: utcInstant(now),
          });
        else this.#deleteEvidence(detail.externalJobId);
        this.#recordSaved(jobId, generation, taskId, now, false);
        return jobId;
      })
      .immediate();
  }
}
