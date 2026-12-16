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
  for (const [id, total] of [
    [detailBatchIds.batch, 27],
    [detailBatchIds.otherBatch, 2],
  ] as const) {
    const items = Array.from({ length: total }, (_, index) => ({
      listContentHash: 'a'.repeat(64),
      adapterVersion: 'fixture',
      discovered: {
        externalJobId: detailBatchIds.child(index),
        sourceUrl: 'https://example.com/job',
        raw: { secret: 'private-fixture-body' },
      },
    }));
    insert.run(
      id,
      detailBatchIds.parent,
      JSON.stringify({ sourceId, runId: detailBatchIds.parent, items }),
      'failed',
      id,
      id,
      total,
      100,
      'permanent',
      '测试详情同步失败',
    );
    client.prepare('UPDATE tasks SET public_state=? WHERE id=?').run(
      JSON.stringify({
        completed: items.slice(2).map((_, i) => i + 2),
        failures: [0, 1].map((index) => ({ index, message: '详情失败' })),
      }),
      id,
    );
  }
}
