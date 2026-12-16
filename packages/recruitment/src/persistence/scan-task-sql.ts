/** 每个物理来源仅展开任务的最新摘要。任务被回收时不能继续显示运行中。 */
export const scanTaskProjection = `(SELECT t.rowid AS rowid,t.id,scan.key AS source_id,
 json_extract(t.private_state,'$.trigger') AS trigger,
 CASE WHEN scan.value->>'$.status'='running' AND t.status IN ('failed','cancelled') THEN t.status ELSE scan.value->>'$.status' END AS status,
 scan.value->>'$.coverage' AS coverage,scan.value->'$.stats' AS stats_json,
 scan.value->>'$.absenceReliable' AS absence_reliable,scan.value->>'$.reason' AS reason,
 CASE WHEN scan.value->>'$.status'='running' THEN t.error_category ELSE scan.value->>'$.errorCategory' END AS error_category,
 CASE WHEN scan.value->>'$.status'='running' THEN t.error_summary ELSE scan.value->>'$.errorSummary' END AS error_summary,
 coalesce(scan.value->>'$.startedAt',t.started_at) AS started_at,coalesce(scan.value->>'$.finishedAt',t.finished_at) AS finished_at
 FROM tasks t JOIN json_each(t.public_state,'$.scans') scan
 WHERE t.task_type='source.sync' AND t.status<>'pending')`;

/** 批量读取来源时只展开一次历史，避免为每行重复解析全部任务。 */
export const latestSourceScans = `(SELECT *,row_number() OVER(PARTITION BY source_id ORDER BY started_at DESC,id DESC) AS position FROM ${scanTaskProjection})`;
