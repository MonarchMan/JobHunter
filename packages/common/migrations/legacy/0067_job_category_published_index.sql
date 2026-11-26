-- 按类别限制扫描，再沿发布时间与稳定 ID 取页；尾列覆盖状态和来源过滤。
-- 保留 COALESCE 的原有空日期语义，不修改职位、评分或分页契约。
CREATE INDEX jobs_category_published_page_idx ON jobs (
  recruitment_category,
  COALESCE(published_at, -1) DESC,
  id ASC,
  status,
  source_id,
  company_id
);
