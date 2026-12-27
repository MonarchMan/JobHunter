import type { SqliteDatabaseHandle } from '@jobhunter/common/persistence/connection';
import { parseId, parseContentHash, utcInstant } from '@jobhunter/common/domain';
import { decideJobMerge } from '@jobhunter/recruitment/domain';
import { SqliteUnitOfWork } from '@jobhunter/recruitment/persistence/unit-of-work';
import { makeNormalizedJob } from '@jobhunter/recruitment/testing';

export const jobId = parseId('018f0000-0000-7000-8000-000000000003', 'Job');
export const revisionId = parseId('018f0000-0000-7000-8000-000000000004', 'JobRevision');

/** 在空库准备单渠道和同步任务，通过生产写入端口生成职位、观察记录及事件。 */
export function persistOfficialJob(
  { client }: SqliteDatabaseHandle,
  normalized = makeNormalizedJob(),
): SqliteUnitOfWork {
  const { companyId, sourceId } = normalized;
  const syncRunId = parseId('018f0000-0000-7000-8000-000000000010', 'SyncRun');
  client
    .prepare(
      `INSERT INTO companies
       (id,slug,name,aliases_json,industry,size_tag,enabled,created_at,updated_at)
       VALUES (?, 'fixture','示例公司','[]','大模型应用','large',1,1,1)`,
    )
    .run(companyId);
  client
    .prepare(
      `INSERT INTO source_channels
       (id,company_id,channel,slug,enabled,created_at,updated_at)
       VALUES ('fixture-channel',?,'social','fixture-social',1,1,1)`,
    )
    .run(companyId);
  client
    .prepare(
      `INSERT INTO job_sources
       (id,company_id,channel_id,slug,adapter_key,base_url,config_json,
       sync_policy_version,sync_policy_json,enabled,support_status,health_status,created_at,updated_at)
       VALUES (?,?,'fixture-channel','fixture-social','fixture','https://example.com','{}','1','{}',1,'supported','healthy',1,1)`,
    )
    .run(sourceId, companyId);
  client
    .prepare(
      `INSERT INTO tasks
       (id,task_type,private_state,status,idempotency_key,attempt_count,available_at,created_at,started_at)
       VALUES (?,'source.sync',?,'running','fixture',1,1,1,1)`,
    )
    .run(syncRunId, JSON.stringify({ sourceId, trigger: 'manual' }));
  const decision = decideJobMerge(null, normalized);
  if (decision.type !== 'create') throw new Error('Expected create decision');
  const uow = new SqliteUnitOfWork(client);
  uow.run(({ jobs }) =>
    jobs.persistMutation({
      decision,
      jobId,
      revisionId,
      statusEventId: '018f0000-0000-7000-8000-000000000005',
      sourcePayloadHash: parseContentHash('a'.repeat(64)),
      sourceUrl: normalized.detailUrl,
      normalizerVersion: '1',
      syncRunId,
      observedAt: utcInstant(1),
    }),
  );
  return uow;
}
