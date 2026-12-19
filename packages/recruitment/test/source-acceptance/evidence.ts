import { parseId } from '@jobhunter/common/domain';
import type { TaskRuntimeContext } from '@jobhunter/common/task-runtime';
import { z } from 'zod';
import type { FirstPartySourceSeed } from '../../src/sources/catalog/types.js';

const count = z.number().int().nonnegative();
const scanSchema = z.object({
  status: z.literal('succeeded'),
  coverage: z.literal('complete'),
  absenceReliable: z.boolean(),
  startedAt: count,
  finishedAt: count,
  stats: z.object({
    discovered: count,
    created: count,
    revised: count,
    unchanged: count,
    filtered: count,
    skippedMissingOfficialBody: count,
    isolated: count,
    restored: count,
    staled: count,
    closed: count,
  }),
});
const detailSchema = z.object({
  status: z.literal('succeeded'),
  payload: z.object({
    sourceId: z.string(),
    items: z.array(z.object({ discovered: z.object({ externalJobId: z.string() }) })).min(1),
  }),
  result: z.object({ completed: z.array(count), failures: z.array(z.unknown()).length(0) }),
});

/** 仅 summary 进入验收报告。外部身份表覆盖累计入库，观察集合只包含本轮实际看到的职位。 */
export interface RoundEvidence {
  readonly identities: ReadonlyMap<string, string>;
  readonly observations: ReadonlySet<string>;
  readonly summary: {
    readonly taskId: string;
    readonly coverage: 'complete';
    readonly absenceReliable: boolean;
    readonly stats: z.infer<typeof scanSchema>['stats'];
    readonly stored: number;
    readonly observed: number;
    readonly details: readonly { taskId: string; completed: number }[];
    readonly changes: { added: number; missing: number; retained: number } | null;
  };
}

/** 任务成功仍可能伴随覆盖警告。只承认当前来源的完整扫描，官网参考总数不参加核算。 */
export function inspectScan(
  ctx: TaskRuntimeContext,
  taskId: string,
  sourceId: string,
): z.infer<typeof scanSchema> {
  const task = ctx.tasks.get(parseId(taskId, 'Task'));
  const parsed = z
    .object({
      taskType: z.literal('source.sync'),
      status: z.literal('succeeded'),
      payload: z.object({ sourceId: z.literal(sourceId) }),
      result: z.object({ scans: z.record(z.string(), scanSchema) }),
    })
    .safeParse(task);
  const scans = parsed.success ? parsed.data.result.scans : undefined;
  const scan = scans?.[sourceId];
  if (!scans || !scan || Object.keys(scans).length !== 1)
    throw new Error('当前来源的扫描证据缺失或覆盖不完整。');
  const { stats } = scan;
  const stored = stats.created + stats.revised + stats.unchanged;
  if (
    stats.isolated ||
    stored + stats.filtered + stats.skippedMissingOfficialBody !== stats.discovered
  )
    throw new Error('发现数与处理统计不一致或存在隔离职位。');
  return scan;
}

/** 详情任务按原同步任务关联，逐一核对完成位置及对应列表身份，不向报告返回原始条目。 */
function inspectDetails(
  ctx: TaskRuntimeContext,
  taskId: string,
  sourceId: string,
  observations: ReadonlySet<string>,
): RoundEvidence['summary']['details'] {
  const ids = ctx.database.client
    .prepare<[string], string>(
      "SELECT id FROM tasks WHERE task_type='source.job-detail' AND json_extract(private_state,'$.runId')=?",
    )
    .pluck()
    .all(taskId);
  return ids.map((id) => {
    const task = detailSchema.safeParse(ctx.tasks.get(parseId(id, 'Task')));
    if (!task.success || task.data.payload.sourceId !== sourceId)
      throw new Error('详情任务失败或所属来源不一致。');
    const { items } = task.data.payload;
    const { completed } = task.data.result;
    if (
      completed.length !== items.length ||
      new Set(completed).size !== items.length ||
      completed.some((index) => index >= items.length) ||
      items.some(({ discovered }) => !observations.has(discovered.externalJobId))
    )
      throw new Error('详情完成位置或对应的职位观察不完整。');
    return { taskId: id, completed: completed.length };
  });
}

/** 验收库内的职位及这次同步的观察结果。旧职位在本轮未出现时仍应保留本地身份。 */
interface JobRow {
  id: string;
  external_job_id: string;
  company_id: string;
  source_id: string;
  recruitment_category: string | null;
  title: string;
  description: string;
  detail_url: string;
  last_seen_at: number;
  observed_at: number | null;
}

/** 同一来源各轮共用隔离库。核对库中真实记录，区分官网列表变动和身份重复写入。 */
export function inspectRound(
  ctx: TaskRuntimeContext,
  target: FirstPartySourceSeed,
  taskId: string,
  previous?: RoundEvidence,
): RoundEvidence {
  // 1、以任务 ID 关联本轮扫描及观察，不把历史入库数当成本轮职位数。
  if (previous?.summary.taskId === taskId) throw new Error('多轮同步复用了同一个任务。');
  const { source, company, channel } = target;
  const { coverage, absenceReliable, stats, startedAt, finishedAt } = inspectScan(
    ctx,
    taskId,
    source.id,
  );
  const rows = ctx.database.client
    .prepare<[string, string], JobRow>(
      `SELECT j.id,j.external_job_id,j.company_id,j.source_id,j.recruitment_category,
       j.title,j.description,j.detail_url,j.last_seen_at,o.observed_at
       FROM jobs j LEFT JOIN job_observations o ON o.job_id=j.id AND o.task_id=?
       WHERE j.source_id=? OR o.task_id IS NOT NULL`,
    )
    .iterate(taskId, source.id);
  const identities = new Map<string, string>();
  const observations = new Set<string>();
  const category = channel.type === 'intern' ? 'internship' : channel.type;
  for (const row of rows) {
    const key = row.external_job_id;
    if (
      !key.trim() ||
      row.source_id !== source.id ||
      row.company_id !== company.id ||
      row.recruitment_category !== category ||
      identities.has(key)
    )
      throw new Error('职位身份重复或与来源、公司、渠道不一致。');
    const url = URL.parse(row.detail_url);
    if (
      !row.title.trim() ||
      !row.description.trim() ||
      !url ||
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password
    )
      throw new Error('职位标题、正文或详情地址无效。');
    identities.set(key, row.id);
    if (row.observed_at === null) {
      if (!previous?.identities.has(key) || row.last_seen_at > startedAt)
        throw new Error('本轮入库或更新的职位缺少任务观察。');
    } else {
      if (
        row.observed_at < startedAt ||
        row.observed_at > finishedAt ||
        row.last_seen_at !== row.observed_at
      )
        throw new Error('职位观察时间与本轮扫描不一致。');
      observations.add(key);
    }
  }
  // 2、相同 ID 可重复发现，过滤或缺正文时也会记录已有职位的观察，因此只按稳定身份核算新增。
  for (const [key, id] of previous?.identities ?? [])
    if (identities.get(key) !== id) throw new Error('已入库的职位身份丢失或发生变化。');
  if (identities.size !== (previous?.identities.size ?? 0) + stats.created)
    throw new Error('新增职位数与实际入库不一致。');
  if (
    observations.size > stats.discovered ||
    (!observations.size && stats.created + stats.revised + stats.unchanged > 0)
  )
    throw new Error('实际职位观察与扫描统计不一致。');
  // 3、相邻轮次按实际出现的 ID 比较，未出现不等同于官网已下架。
  let retained = 0;
  for (const key of observations) if (previous?.observations.has(key)) retained += 1;
  return {
    identities,
    observations,
    summary: {
      taskId,
      coverage,
      absenceReliable,
      stats,
      stored: identities.size,
      observed: observations.size,
      details: inspectDetails(ctx, taskId, source.id, observations),
      changes: previous
        ? {
            added: observations.size - retained,
            missing: previous.observations.size - retained,
            retained,
          }
        : null,
    },
  };
}
