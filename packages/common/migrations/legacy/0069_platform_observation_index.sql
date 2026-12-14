-- 表级 UNIQUE 生成的自动索引无法单独删除。保留所有历史观察和官网唯一性，平台索引只覆盖真实平台任务。
CREATE TABLE job_observations_next (
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  sync_run_id TEXT REFERENCES tasks(id) ON DELETE RESTRICT,
  observed_at INTEGER NOT NULL,
  platform_task_id TEXT REFERENCES tasks(id) ON DELETE RESTRICT,
  CHECK ((sync_run_id IS NOT NULL AND platform_task_id IS NULL) OR (sync_run_id IS NULL AND platform_task_id IS NOT NULL)),
  UNIQUE(job_id, sync_run_id)
);
--> statement-breakpoint
INSERT INTO job_observations_next (job_id, sync_run_id, observed_at, platform_task_id)
  SELECT job_id, sync_run_id, observed_at, platform_task_id FROM job_observations;
--> statement-breakpoint
DROP TABLE job_observations;
--> statement-breakpoint
ALTER TABLE job_observations_next RENAME TO job_observations;
--> statement-breakpoint
CREATE INDEX job_observations_observed_idx ON job_observations(observed_at);
--> statement-breakpoint
CREATE UNIQUE INDEX job_observations_platform_idx ON job_observations(platform_task_id, job_id)
  WHERE platform_task_id IS NOT NULL;
