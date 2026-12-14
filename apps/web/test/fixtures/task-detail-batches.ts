import type { openSqliteDatabase } from '@jobhunter/common/persistence/connection';

/** 隔离夹具使用独立 ID 段，同时提供多页混合状态和另一批次。 */
export const detailBatchIds = {
  parent: '018f0000-0000-7000-8d00-000000000100',
  batch: '018f0000-0000-7000-8d00-000000000101',
  otherBatch: '018f0000-0000-7000-8d00-000000000102',
  child: (index: number): string =>
    `018f0000-0000-7000-8d00-${String(200 + index).padStart(12, '0')}`,
};

/** 只写入隔离测试库，构造真实 Handler 可解析的输入和不应泄露的原始正文。 */
export function seedTaskDetailBatches(
  client: ReturnType<typeof openSqliteDatabase>['client'],
  sourceId: string,
): void {
  client
    .prepare(
      `INSERT INTO tasks
    (id, task_type, private_state, status, idempotency_key, attempt_count, available_at, created_at)
    VALUES (?, 'source.health-check', ?, 'succeeded', 'detail-fixture-parent', 1, 1, 1)`,
    )
    .run(detailBatchIds.parent, JSON.stringify({ sourceId }));
  const insert = client.prepare(`INSERT INTO tasks
    (id, parent_task_id, task_type, private_state, status, idempotency_key, concurrency_key,
      attempt_count, available_at, created_at, started_at, finished_at, error_category, error_summary)
    VALUES (?, ?, 'source.job-detail', ?, ?, ?, ?, 3, 1, ?, 1, ?, ?, ?)`);
  for (let index = 0; index < 29; index += 1) {
    const id = detailBatchIds.child(index);
    const status =
      index < 2 || index >= 27
        ? 'failed'
        : index === 2
          ? 'running'
          : index === 3
            ? 'pending'
            : index === 4
              ? 'cancelled'
              : 'succeeded';
    insert.run(
      id,
      detailBatchIds.parent,
      JSON.stringify({
        sourceId,
        runId: index < 27 ? detailBatchIds.batch : detailBatchIds.otherBatch,
        listContentHash: 'a'.repeat(64),
        adapterVersion: 'fixture',
        discovered: {
          externalJobId: id,
          sourceUrl: 'https://example.com/job',
          raw: { secret: 'private-fixture-body' },
        },
      }),
      status,
      `detail-fixture:${id}`,
      `source-detail:${sourceId}:${id}`,
      10 + index,
      status === 'running' || status === 'pending' ? null : 100,
      status === 'failed' ? 'permanent' : null,
      status === 'failed' ? '测试详情同步失败' : null,
    );
  }
}
