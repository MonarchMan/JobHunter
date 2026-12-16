-- 常规分页按当前画像与本页内容读取评分，工作台可直接从索引取得排除状态和分数。
CREATE INDEX job_metadata_profile_content_idx ON job_metadata(
  json_extract(value,'$.profile_version_id'),
  json_extract(value,'$.content_id'),
  json_extract(value,'$.filter_status'),
  json_extract(value,'$.total_score')
) WHERE name='match_result';
--> statement-breakpoint
-- 按来源集合统计职位时无需读取职位正文或逐行访问公司。
CREATE INDEX jobs_source_category_status_idx ON jobs(source_id, recruitment_category, status);
