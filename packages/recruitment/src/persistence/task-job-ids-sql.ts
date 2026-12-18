/** 任务关联职位使用实际观察或冻结目标；历史上已失去关联的职位不扩大到公司全量。绑定参数为任务 ID。 */
export const taskJobIdsSql = `WITH selected_task AS (SELECT * FROM tasks WHERE id=?)
  SELECT o.job_id FROM selected_task t JOIN job_observations o ON o.platform_task_id=t.id
  WHERE t.task_type GLOB 'platform.*'
  UNION
  SELECT o.job_id FROM selected_task t JOIN job_observations o ON o.task_id=t.id
  WHERE t.task_type='source.sync'
  UNION
  SELECT j.id FROM selected_task t JOIN json_each(t.private_state,'$.items') item
    JOIN jobs j ON j.source_id=coalesce(t.source_id,json_extract(t.private_state,'$.sourceId'))
      AND j.external_job_id=json_extract(item.value,'$.discovered.externalJobId')
  WHERE t.task_type='source.job-detail'
  UNION
  SELECT j.id FROM selected_task t JOIN jobs j ON j.content_id=json_extract(t.private_state,'$.jobRevisionId')
    OR j.id=json_extract(t.private_state,'$.jobId')
  WHERE t.task_type IN ('match.score-job','match.compute-revision')
  UNION
  SELECT j.id FROM selected_task t JOIN jobs j ON j.id=CASE json_extract(t.private_state,'$.mode')
    WHEN 'rules' THEN substr(t.idempotency_key,length('match.score-job:rules:')+1,36)
    WHEN 'llm' THEN substr(t.idempotency_key,length('match.score-job:llm:')+1,36) END
  WHERE t.task_type='match.score-job' AND instr(t.idempotency_key,'match.score-job:' || json_extract(t.private_state,'$.mode') || ':' || j.id || ':' || json_extract(t.private_state,'$.profileVersionId') || ':')=1
  UNION
  SELECT j.id FROM selected_task t JOIN json_each(t.private_state,'$.jobRevisionIds') revision
    JOIN jobs j ON j.content_id=revision.value
  WHERE t.task_type='match.score-batch'
  UNION
  SELECT j.id FROM selected_task t JOIN json_each(t.private_state,'$.jobIds') job
    JOIN jobs j ON j.id=job.value
  WHERE t.task_type='match.score-batch'`;
