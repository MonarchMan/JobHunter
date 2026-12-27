import './fixtures/command-tasks.js';
import { commandDatabase, seedProfile } from './fixtures/database.js';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { it, expect } from 'vitest';
import { createProductionTaskApplication } from '../src/task-runtime.js';
import { command } from './fixtures/cli.js';
const jobId = '018f0000-0000-7000-8000-000000000401';
/** 搜索、导出、评分使用同一组已同步、过期和已关闭职位。 */
async function jobDatabase(): ReturnType<typeof commandDatabase> {
  const database = await commandDatabase();
  const insert = database.client.prepare(`
      INSERT INTO jobs
        (id, company_id, source_id, external_job_id, title, department, job_family,
         locations_json, employment_type, experience_text, education_text, description,
         detail_url, apply_url, status, missing_count, content_hash, first_seen_at,
         last_seen_at, created_at, updated_at)
      VALUES
        (?, '018f0000-0000-7000-8000-000000000101',
         '018f0000-0000-7000-8000-000000000201', ?, ?, '大模型平台', '研发',
         ?, '全职', '3 年', '本科', ?, ?, ?, ?, 0, ?, 1, 2, 1, ?)`);
  for (const [index, title, location, status] of [
    [1, 'Agent 开发工程师', '北京', 'active'],
    [2, '大模型应用工程师', '深圳', 'stale'],
    [3, '历史算法工程师', '上海', 'closed'],
  ] as const) {
    insert.run(
      '018f0000-0000-7000-8000-00000000040' + String(index),
      'cli-job-' + String(index),
      title,
      JSON.stringify([location]),
      '使用 TypeScript 开发 Agent 平台。',
      'https://careers.tencent.com/job/' + String(index),
      'https://careers.tencent.com/apply/' + String(index),
      status,
      'b'.repeat(64),
      4 - index,
    );
  }
  return database;
}
it('按状态筛选、翻页并导出职位', async () => {
  const { dataRoot } = await jobDatabase();
  const job = (...args: string[]): ReturnType<typeof command> =>
    command(dataRoot, ['job', ...args]);
  const first = await job('list', '--company', 'tencent', '--limit', '1');
  const { nextCursor } = first.body.data as { nextCursor: string };
  expect(first.body).toMatchObject({ ok: true, data: { items: [{ id: jobId }] } });
  expect(nextCursor).toBeTruthy();
  expect((await job('list', '--limit', '1', '--cursor', nextCursor)).body).toMatchObject({
    data: { items: [{ status: 'stale' }] },
  });
  expect((await job('list', '--status', 'closed')).body).toMatchObject({
    data: { items: [{ status: 'closed' }] },
  });
  expect((await job('show', jobId)).body).toMatchObject({ data: { job: { companyName: '腾讯' } } });
  const csvPath = path.join(dataRoot, '导出 结果', '职位.csv');
  const exported = await job('export', csvPath, '--format', 'csv', '--bom');
  expect(exported.body).toMatchObject({ ok: true, data: { count: 2, path: csvPath } });
  const csv = await readFile(csvPath, 'utf8');
  expect(csv.startsWith('\uFEFF"id"')).toBe(true);
  expect(csv).toContain('Agent 开发工程师');
  expect(csv).not.toContain('历史算法工程师');
  const jsonPath = path.join(dataRoot, '职位.json');
  await job('export', jsonPath, '--format', 'json', '--location', '北京');
  expect(JSON.parse(await readFile(jsonPath, 'utf8'))).toMatchObject({
    jobs: [{ title: 'Agent 开发工程师' }],
  });
});
it('命令提交规则评分，任务引擎完成后可查询评分依据', async () => {
  const { dataRoot, client } = await jobDatabase();
  const profileId = seedProfile(client);
  client
    .prepare(
      "UPDATE jobs SET content_id=?,source_payload_hash=?,source_url=detail_url,recruitment_category='social' WHERE id=?",
    )
    .run('018f0000-0000-7000-8000-000000000604', 'a'.repeat(64), jobId);
  const queued = await command(dataRoot, ['match', 'score', jobId]);
  expect(queued.exitCode).toBe(0);
  const { task } = queued.body.data as { task: { id: string } };
  const worker = createProductionTaskApplication({ dataRoot, workerId: 'match-e2e' });
  try {
    expect(await worker.engine.runOnce('match.score-job')).toBe(true);
  } finally {
    await worker.close();
  }
  expect((await command(dataRoot, ['task', 'show', task.id])).body).toMatchObject({
    data: { task: { status: 'succeeded' } },
  });
  const listed = await command(dataRoot, ['match', 'list', profileId]);
  const { items } = listed.body.data as { items: { match: { id: string; totalScore: number } }[] };
  expect(items[0]?.match.totalScore).toBeGreaterThan(0);
  const shown = await command(dataRoot, ['match', 'show', items[0]?.match.id ?? 'missing']);
  expect(shown.body).toMatchObject({
    ok: true,
    data: {
      job: { title: 'Agent 开发工程师' },
      advice: null,
      match: {
        components: expect.any(Array) as unknown,
        ruleOutcomes: expect.any(Array) as unknown,
      },
    },
  });
}, 90000);
it.each(['job', 'match', 'profile', 'task'])('未知 %s 返回稳定错误码', async (type) => {
  const { dataRoot } = await commandDatabase();
  const missing = await command(dataRoot, [type, 'show', '018f0000-0000-7000-8000-000000009999']);
  expect(missing).toMatchObject({
    exitCode: 3,
    body: { ok: false, error: { code: type.toUpperCase() + '_NOT_FOUND' } },
    stderr: '',
  });
});
