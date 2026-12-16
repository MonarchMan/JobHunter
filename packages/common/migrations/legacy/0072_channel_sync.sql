-- 1、来源持有增量游标与当前执行权。任务清理不得清除成功游标。
ALTER TABLE job_sources ADD COLUMN cursor_json TEXT;
--> statement-breakpoint
ALTER TABLE job_sources ADD COLUMN active_sync_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX job_sources_active_sync_idx ON job_sources(active_sync_task_id) WHERE active_sync_task_id IS NOT NULL;
--> statement-breakpoint
UPDATE job_sources SET cursor_json=(
 SELECT private_state -> '$.cursorOut' FROM tasks WHERE task_type='source.scan'
 AND source_id=job_sources.id AND status='succeeded' AND json_extract(public_state,'$.status')='succeeded'
 AND json_extract(private_state,'$.cursorOut') IS NOT NULL ORDER BY finished_at DESC,id DESC LIMIT 1
);
--> statement-breakpoint
-- 2、无父任务的直接导入复用自身身份，每个任务和物理来源仅迁移最后一次扫描。
CREATE TEMP TABLE scan_merge AS SELECT id,COALESCE(parent_task_id,id) task_id,source_id,
 row_number() OVER (PARTITION BY COALESCE(parent_task_id,id),source_id ORDER BY started_at DESC,id DESC) position,
 json_object('status',CASE WHEN status='succeeded' THEN coalesce(json_extract(public_state,'$.status'),status)
 WHEN status='running' THEN 'cancelled' ELSE status END,
 'coverage',coalesce(json_extract(public_state,'$.coverage'),'unknown'),
 'absenceReliable',json(CASE WHEN json_extract(public_state,'$.coverageEvidence.absenceReliable') THEN 'true' ELSE 'false' END),
 'reason',json_extract(public_state,'$.coverageEvidence.reason'),
 'stats',json_set(json_remove(coalesce(public_state -> '$.stats','{}'),'$.followupEnqueued','$.skippedNonDomestic','$.skippedOutOfScope','$.skippedUnknownRegion'),
 '$.filtered',coalesce(json_extract(public_state,'$.stats.skippedNonDomestic'),0)+coalesce(json_extract(public_state,'$.stats.skippedOutOfScope'),0)+coalesce(json_extract(public_state,'$.stats.skippedUnknownRegion'),0)),
 'errorCategory',error_category,'errorSummary',error_summary,'startedAt',started_at,'finishedAt',coalesce(finished_at,started_at)) summary
 FROM tasks WHERE task_type='source.scan';
--> statement-breakpoint
CREATE UNIQUE INDEX scan_merge_id ON scan_merge(id);
--> statement-breakpoint
CREATE INDEX scan_merge_owner ON scan_merge(task_id,position);
--> statement-breakpoint
UPDATE tasks SET task_type='source.sync',private_state=json_remove(private_state,'$.cursorOut','$.parentAttempt'),
 public_state=NULL,status=CASE WHEN status='running' THEN 'cancelled' ELSE status END,finished_at=coalesce(finished_at,started_at)
 WHERE task_type='source.scan' AND parent_task_id IS NULL;
--> statement-breakpoint
UPDATE tasks SET public_state=json_set(json_remove(coalesce(public_state,'{}'),'$.runId','$.runs'),
 '$.scans',(SELECT json_group_object(source_id,json(summary)) FROM scan_merge WHERE task_id=tasks.id AND position=1))
 WHERE id IN (SELECT task_id FROM scan_merge) AND status NOT IN ('pending','running');
--> statement-breakpoint
-- 3、同一职位的多次重扫观察合并到最新时间，平台观察保持原关联。
ALTER TABLE job_observations RENAME COLUMN sync_run_id TO task_id;
--> statement-breakpoint
-- 父行清理时按任务检查外键，避免对每个已合并的旧任务全表扫描。
CREATE INDEX job_observations_task_idx ON job_observations(task_id) WHERE task_id IS NOT NULL;
--> statement-breakpoint
ALTER TABLE sync_seen_jobs RENAME COLUMN sync_run_id TO task_id;
--> statement-breakpoint
DELETE FROM sync_seen_jobs WHERE task_id IN (SELECT id FROM scan_merge);
--> statement-breakpoint
INSERT INTO job_observations(job_id,task_id,observed_at)
 SELECT o.job_id,m.task_id,max(o.observed_at) FROM job_observations o JOIN scan_merge m ON m.id=o.task_id
 WHERE m.task_id<>m.id GROUP BY o.job_id,m.task_id
 ON CONFLICT(job_id,task_id) DO UPDATE SET observed_at=max(observed_at,excluded.observed_at);
--> statement-breakpoint
DELETE FROM job_observations WHERE task_id IN (SELECT id FROM scan_merge WHERE id<>task_id);
--> statement-breakpoint
UPDATE tasks SET parent_task_id=(SELECT task_id FROM scan_merge WHERE id=tasks.parent_task_id)
 WHERE parent_task_id IN (SELECT id FROM scan_merge WHERE id<>task_id);
--> statement-breakpoint
-- 同轮已结束的详情冻结为一批。含独立审计、后继或未结束工作的记录保留原身份。
CREATE TEMP TABLE detail_merge AS
WITH eligible AS (
 SELECT t.*, CASE WHEN status NOT IN ('succeeded','failed') OR
    EXISTS(SELECT 1 FROM task_retry_logs r WHERE r.task_id=t.id) OR
    EXISTS(SELECT 1 FROM tasks child WHERE child.parent_task_id=t.id)
    THEN id ELSE '' END AS separate
 FROM tasks t WHERE task_type='source.job-detail' AND source_run_id IS NOT NULL
 AND source_id IS NOT NULL AND json_type(private_state,'$.discovered')='object'
)
SELECT id,first_value(id) OVER batch AS leader,row_number() OVER batch - 1 AS position,
 private_state,status,error_summary,error_category,attempt_count,created_at,started_at,finished_at
FROM eligible WINDOW batch AS (PARTITION BY source_run_id,source_id,separate ORDER BY created_at,id);
--> statement-breakpoint
CREATE INDEX detail_merge_leader ON detail_merge(leader,position);
--> statement-breakpoint
WITH batches AS (
 SELECT leader,json_group_array(json_remove(private_state,'$.sourceId','$.runId') ORDER BY position) items,
 json_group_array(position ORDER BY position) FILTER (WHERE status='succeeded') completed,
 json_group_array(json_object('index',position,'message',coalesce(error_summary,'详情失败')) ORDER BY position) FILTER (WHERE status='failed') failures,
 max(attempt_count) attempts,min(started_at) started,max(finished_at) finished
 FROM detail_merge GROUP BY leader HAVING count(*)>1
)
UPDATE tasks SET private_state=json_object('sourceId',source_id,
 'runId',coalesce((SELECT task_id FROM scan_merge WHERE id=tasks.source_run_id),source_run_id),'items',json(b.items)),
 public_state=json_object('completed',json(b.completed),'failures',json(b.failures)),
 status=CASE WHEN json_array_length(b.failures)>0 THEN 'failed' ELSE 'succeeded' END,
 error_category=(SELECT error_category FROM detail_merge WHERE leader=b.leader AND status='failed' ORDER BY position LIMIT 1),
 error_summary=json_extract(b.failures,'$[0].message'),attempt_count=b.attempts,started_at=b.started,finished_at=b.finished
 FROM batches b WHERE tasks.id=b.leader;
--> statement-breakpoint
DELETE FROM tasks WHERE id IN (SELECT id FROM detail_merge WHERE id<>leader);
--> statement-breakpoint
DROP TABLE detail_merge;
--> statement-breakpoint
-- 其余详情转换成单项冻结列表。
UPDATE tasks SET private_state=json_object('sourceId',source_id,'runId',coalesce((SELECT task_id FROM scan_merge WHERE id=tasks.source_run_id),source_run_id),
 'items',json_array(json_remove(private_state,'$.sourceId','$.runId'))),
 public_state=CASE WHEN status='succeeded' THEN '{"completed":[0],"failures":[]}'
 WHEN status='failed' THEN json_object('completed',json_array(),'failures',json_array(json_object('index',0,'message',coalesce(error_summary,'详情失败')))) END
 WHERE task_type='source.job-detail' AND json_type(private_state,'$.discovered')='object';
--> statement-breakpoint
DELETE FROM tasks WHERE task_type='source.scan';
--> statement-breakpoint
DROP TABLE scan_merge;
--> statement-breakpoint
DROP TRIGGER tasks_scan_official_source;
--> statement-breakpoint
DROP TRIGGER tasks_close_unfinished_stages;
--> statement-breakpoint
DROP INDEX tasks_scan_running_source_idx;
--> statement-breakpoint
DROP INDEX tasks_scan_source_started_idx;
--> statement-breakpoint
DROP INDEX tasks_scan_latest_idx;
--> statement-breakpoint
DROP INDEX tasks_detail_batch_idx;
--> statement-breakpoint
CREATE INDEX tasks_sync_latest_idx ON tasks(started_at DESC,id DESC) WHERE task_type='source.sync';
--> statement-breakpoint
-- 4、通用调度器替换评分检查点时保留同次执行的来源摘要。重新入队必须清空。
CREATE TRIGGER sync_keep_summary AFTER UPDATE OF public_state ON tasks
WHEN OLD.task_type='source.sync' AND OLD.status='running' AND NEW.status<>'pending'
 AND json_type(OLD.public_state,'$.scans')='object' AND json_type(NEW.public_state,'$.scans') IS NULL
BEGIN
 UPDATE tasks SET public_state=json_set(CASE WHEN NEW.status='succeeded'
   THEN json_remove(coalesce(NEW.public_state,'{}'),'$.runId','$.runs','$.status','$.coverage')
   ELSE coalesce(NEW.public_state,'{}') END,'$.scans',json_extract(OLD.public_state,'$.scans')) WHERE id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER sync_release_source AFTER UPDATE OF status,lease_owner ON tasks
WHEN OLD.task_type='source.sync' AND OLD.status='running' AND (NEW.status<>'running' OR OLD.lease_owner IS NOT NEW.lease_owner)
BEGIN
 UPDATE job_sources SET active_sync_task_id=NULL WHERE active_sync_task_id=NEW.id;
 DELETE FROM sync_seen_jobs WHERE task_id=NEW.id;
 UPDATE tasks SET private_state=json_remove(private_state,'$.resume')
 WHERE id=NEW.id AND NEW.status='succeeded' AND json_type(private_state,'$.resume') IS NOT NULL;
END;
--> statement-breakpoint
-- 5、通用运行时先写私有恢复输入再清空公开状态。仅携带已确认完成的来源，重扫与失败项均不继承。
CREATE TRIGGER sync_save_completed AFTER UPDATE OF status ON tasks
WHEN NEW.task_type='source.sync' AND NEW.status='pending' AND OLD.status<>'pending'
 AND json_type(NEW.private_state,'$.resume.runs')='array'
BEGIN
 UPDATE tasks SET private_state=json_set(NEW.private_state,'$.resume.scans',(
   SELECT json_group_object(s.key,json(s.value)) FROM json_each(OLD.public_state,'$.scans') s
   WHERE s.key IN (SELECT value->>'$.sourceId' FROM json_each(NEW.private_state,'$.resume.runs'))
   AND s.value->>'$.status' IN ('succeeded','partial')
 )),source_id=NEW.source_id WHERE id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER sync_restore_completed AFTER UPDATE OF status ON tasks
WHEN NEW.task_type='source.sync' AND NEW.status='running' AND OLD.status='pending'
 AND json_type(NEW.private_state,'$.resume.scans')='object'
BEGIN
 UPDATE tasks SET public_state=json_object('scans',json_extract(NEW.private_state,'$.resume.scans')) WHERE id=NEW.id;
END;
--> statement-breakpoint
-- 多来源任务更新恢复输入时也必须保持首来源索引。
DROP TRIGGER tasks_diagnostic_projection_update;
--> statement-breakpoint
CREATE TRIGGER tasks_diagnostic_projection_update AFTER UPDATE OF private_state ON tasks BEGIN
 UPDATE tasks SET source_run_id=CASE WHEN json_type(NEW.private_state,'$.runId')='text'
 THEN json_extract(NEW.private_state,'$.runId') END,
 source_id=CASE WHEN json_type(NEW.private_state,'$.sourceId')='text' THEN json_extract(NEW.private_state,'$.sourceId')
 WHEN json_type(NEW.private_state,'$.sourceIds[0]')='text' THEN json_extract(NEW.private_state,'$.sourceIds[0]') END
 WHERE id=NEW.id;
END;
