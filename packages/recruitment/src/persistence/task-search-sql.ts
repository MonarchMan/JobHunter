import type Database from 'better-sqlite3';
import { taskSearchNames } from '../contracts/task-presentation.js';
import { platformDefinitions, platformProviderKeys } from '../platform/contracts/catalog.js';

const channels = new Map([
  ['校招', 'campus'],
  ['校园招聘', 'campus'],
  ['实习', 'intern'],
  ['实习生', 'intern'],
  ['社招', 'social'],
  ['社会招聘', 'social'],
]);

/** 将连写关键词切成已知关联词和普通词；渠道词保留结构化值供数据库精确匹配。 */
export function taskSearchTerms(client: Database.Database, query: string): string {
  const companyNames = client
    .prepare(
      `
    SELECT name FROM companies
    UNION
    SELECT alias.value FROM companies, json_each(companies.aliases_json) alias
    WHERE alias.type = 'text'
  `,
    )
    .pluck()
    .all() as string[];
  const names = new Set(
    [
      ...companyNames,
      ...platformProviderKeys.flatMap((key) => [
        key,
        ...platformDefinitions[key].label.split(/\s+/u),
      ]),
    ]
      .map((name) => name.trim().toLowerCase())
      .filter((name) => name.length > 1),
  );
  const channelNames = [...channels.keys()];
  // 同时存在「腾讯」和「腾讯校招」时，后者仍可解析为公司加渠道。
  const known = [
    ...channelNames,
    ...[...names].filter(
      (name) =>
        !channelNames.some(
          (channel) => name.endsWith(channel) && names.has(name.slice(0, -channel.length)),
        ),
    ),
  ].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(
    `(${known
      .map((name) => {
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
        // 英文品牌和数字别名可紧贴中文，不能从任务 ID 或英文单词中间拆出。
        return /^[\da-z.-]+$/u.test(name) ? `(?<![a-z0-9-])${escaped}(?![a-z0-9-])` : escaped;
      })
      .join('|')})`,
    'gu',
  );
  const terms = new Set(
    query
      .normalize('NFKC')
      .toLowerCase()
      .split(/[\s,，、;；]+/u)
      .flatMap((word) => word.split(pattern))
      .filter(Boolean),
  );
  return JSON.stringify([...terms].map((word) => ({ word, channel: channels.get(word) ?? null })));
}

/** 名称和平台词用于 SQL 中的共享匹配，值始终通过参数绑定。 */
export const boundTaskSearchNames = JSON.stringify(taskSearchNames);

/** 普通词可由任务自身匹配；其余词必须在同一来源或同一职位关联上满足。 */
export const taskSearchCondition = `EXISTS (
  WITH remaining AS MATERIALIZED (
    SELECT json_extract(value, '$.word') AS word, json_extract(value, '$.channel') AS channel
    FROM json_each(@taskTerms)
    WHERE channel IS NOT NULL OR (
      instr(lower(task_entries.id), word) = 0
      AND instr(replace(lower(coalesce(search_labels.name, '其他后台任务')), ' ', ''), word) = 0
    )
  )
  SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM remaining)
  UNION ALL
  SELECT 1 FROM (
    SELECT source.company_id, channel.channel, source.provider_key
    FROM job_sources source JOIN source_channels channel ON channel.id = source.channel_id
    WHERE task_entries.task_type IN ('source.sync','source.job-detail','source.health-check')
      AND source.id IN (
        SELECT task_entries.source_id
        UNION ALL
        SELECT value FROM json_each(task_entries.private_state, '$.sourceIds')
        WHERE task_entries.task_type = 'source.sync'
      )
    UNION ALL
    SELECT job.company_id, CASE job.recruitment_category WHEN 'internship' THEN 'intern' ELSE job.recruitment_category END,
           source.provider_key
    FROM jobs job JOIN job_sources source ON source.id = job.source_id
    WHERE job.id IN (
      SELECT id FROM jobs
      WHERE task_entries.task_type IN ('match.compute-revision','match.score-job','match.score-batch')
        AND content_id IN (
          SELECT json_extract(task_entries.private_state, '$.jobRevisionId')
          UNION ALL
          SELECT value FROM json_each(task_entries.private_state, '$.jobRevisionIds')
          WHERE task_entries.task_type = 'match.score-batch'
        )
        UNION ALL
        SELECT job_id FROM job_observations WHERE platform_task_id = task_entries.id
          AND task_entries.task_type GLOB 'platform.*'
    )
  ) related
  JOIN companies company ON company.id = related.company_id
  LEFT JOIN task_search_names platform ON platform.type = 'platform.' || related.provider_key
  WHERE NOT EXISTS (
    SELECT 1 FROM remaining term
    WHERE CASE WHEN term.channel IS NOT NULL THEN term.channel IS NOT related.channel
      ELSE instr(replace(lower(company.name), ' ', ''), term.word) = 0
        AND instr(replace(lower(coalesce(platform.name, '')), ' ', ''), term.word) = 0
        AND NOT EXISTS (
          SELECT 1 FROM json_each(company.aliases_json) alias
          WHERE alias.type = 'text' AND instr(replace(lower(alias.value), ' ', ''), term.word) > 0
        )
    END
  )
)`;
