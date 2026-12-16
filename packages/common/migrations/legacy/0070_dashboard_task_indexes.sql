-- 沿卡片顺序查找少量未评分职位，同一时间的记录由 SQLite 按 rowid 稳定排列。
CREATE INDEX jobs_dashboard_recent_idx ON jobs(first_seen_at DESC, updated_at DESC)
WHERE status = 'active' AND content_id IS NOT NULL;
--> statement-breakpoint
-- 工作台仅显示最近结束的扫描，不读取进行中的扫描。
CREATE INDEX tasks_scan_latest_idx ON tasks(finished_at DESC, id DESC)
WHERE task_type = 'source.scan' AND finished_at IS NOT NULL;
--> statement-breakpoint
-- 只索引需要展示计数的根任务，完成的历史任务不占用此索引。
CREATE INDEX tasks_root_status_idx ON tasks(status, parent_task_id)
WHERE parent_task_id IS NULL AND status IN ('pending', 'failed');
--> statement-breakpoint
-- 日期过滤先定位当前窗口，批次内统计继续使用已有的运行及来源索引。
CREATE INDEX tasks_created_type_idx ON tasks(created_at, task_type);
--> statement-breakpoint
-- 沿用批次索引的前两列，按创建时间确定批次顺序，无需读取所有子任务的正文。
DROP INDEX tasks_detail_batch_idx;
--> statement-breakpoint
CREATE INDEX tasks_detail_batch_idx ON tasks(source_run_id, source_id, created_at)
WHERE task_type = 'source.job-detail';
