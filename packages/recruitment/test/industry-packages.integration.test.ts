import { describe, expect, it } from 'vitest';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { parseId } from '@jobhunter/common/domain';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { createTaskRuntime } from '@jobhunter/common/task-runtime';
import { SqliteRuntimeReferenceReader } from '@jobhunter/common/persistence/runtime-reference-reader';
import type { ScheduleService, TaskService } from '@jobhunter/common/tasks';
import { SqliteJobQueryRepository } from '../src/persistence/job-query-repository.js';
import { SqliteWebSourceRepository } from '../src/persistence/web-source-repository.js';
import { assertSourceCatalogAvailable } from '../src/persistence/source-catalog-seed.js';
import { composeSourceRuntime } from '../src/sources/catalog/runtime.js';
import { createRecruitmentTasks } from '../src/tasks/index.js';
import { fixtureIndustry, overlappingIndustries } from './fixtures/industry-packages.js';
import { smartAutoIndustryPackage } from '../src/sources/catalog/industries/smart-auto.js';
import { createFirstPartySourceComposition } from '../src/sources/catalog/default-runtime.js';

describe('industry plugin worker loop', () => {
  it('seeds the real smart-auto plugin and enables its supported internship channels', async () => {
    const root = await createTemporaryDataRoot('jh-auto-industry-');
    const composition = createFirstPartySourceComposition([smartAutoIndustryPackage]);
    const worker = createTaskRuntime({ dataRoot: root.path, periodicEnabled: false }, [
      (context) =>
        createRecruitmentTasks(context, {
          sourceComposition: composition,
          jobIntakePolicy: {
            isReady: () => true,
            accepts: () => true,
            allowedJobFamilies: () => ['研发'],
          },
          searchProvider: { plan: () => ({ profileVersionId: 'unused', keywords: [] }) },
          references: [new SqliteRuntimeReferenceReader(context.database.client)],
        }),
    ]);
    const database = openSqliteDatabase({ dataRoot: root.path });
    try {
      expect(database.client.prepare('SELECT count(*) FROM companies').pluck().get()).toBe(18);
      expect(database.client.prepare('SELECT count(*) FROM source_channels').pluck().get()).toBe(
        54,
      );
      expect(
        database.client
          .prepare('SELECT count(*) FROM job_sources WHERE company_id IS NOT NULL')
          .pluck()
          .get(),
      ).toBe(58);
      expect(
        database.client
          .prepare(
            'SELECT adapter_key, coverage_role FROM job_sources WHERE channel_id = ? ORDER BY adapter_key',
          )
          .all('018f0000-0000-7000-8200-000000012401'),
      ).toEqual([
        { adapter_key: 'lixiang.intern', coverage_role: 'required' },
        { adapter_key: 'lixiang.intern.social', coverage_role: 'required' },
      ]);
      expect(
        database.client
          .prepare('SELECT count(*) FROM source_channels WHERE enabled=1')
          .pluck()
          .get(),
      ).toBe(17);
      const web = new SqliteWebSourceRepository(database.client, undefined, composition.catalog);
      expect(web.list()).toHaveLength(58);
    } finally {
      database.close();
      await worker.close();
      await root.cleanup();
    }
  });
  it('seeds one company and reconciles exactly one sync schedule per shared or exclusive source', async () => {
    const root = await createTemporaryDataRoot('jh-shared-industry-');
    const composition = composeSourceRuntime(overlappingIndustries());
    let schedules: ScheduleService | undefined;
    const worker = createTaskRuntime({ dataRoot: root.path, periodicEnabled: false }, [
      (context) => {
        schedules = context.schedules;
        return createRecruitmentTasks(context, {
          sourceComposition: composition,
          jobIntakePolicy: {
            isReady: () => true,
            accepts: () => true,
            allowedJobFamilies: () => ['研发'],
          },
          searchProvider: { plan: () => ({ profileVersionId: 'unused', keywords: [] }) },
          references: [new SqliteRuntimeReferenceReader(context.database.client)],
        });
      },
    ]);
    const database = openSqliteDatabase({ dataRoot: root.path });
    try {
      expect(database.client.prepare('SELECT slug FROM companies').pluck().all()).toEqual(['didi']);
      expect(
        database.client
          .prepare(
            'SELECT adapter_key FROM job_sources WHERE company_id IS NOT NULL ORDER BY adapter_key',
          )
          .pluck()
          .all(),
      ).toEqual(['didi.campus', 'didi.campus.elite']);
      expect(
        schedules
          ?.list('source.sync:')
          .map((s) => s.id)
          .sort(),
      ).toEqual(composition.catalog.flatMap((entry) => entry.sources.map((s) => s.id)).sort());
    } finally {
      database.close();
      await worker.close();
      await root.cleanup();
    }
  });
  it('seeds two industries, executes real tasks, deduplicates and exposes jobs through page queries', async () => {
    const root = await createTemporaryDataRoot('jh-industry-');
    const composition = composeSourceRuntime([
      fixtureIndustry('manufacturing', 70),
      fixtureIndustry('energy', 71),
    ]);
    let tasks: TaskService | undefined;
    const worker = createTaskRuntime({ dataRoot: root.path, periodicEnabled: false }, [
      (context) => {
        tasks = context.tasks;
        return createRecruitmentTasks(context, {
          sourceComposition: composition,
          jobIntakePolicy: {
            isReady: () => true,
            accepts: () => true,
            allowedJobFamilies: () => ['研发'],
          },
          searchProvider: { plan: () => ({ profileVersionId: 'unused', keywords: [] }) },
          references: [new SqliteRuntimeReferenceReader(context.database.client)],
        });
      },
    ]);
    const database = openSqliteDatabase({ dataRoot: root.path });
    try {
      if (!tasks) throw new Error('Missing task service');
      expect(database.client.prepare('SELECT count(*) AS count FROM companies').get()).toEqual({
        count: 2,
      });
      for (const entry of composition.catalog) {
        const source = entry.sources[0];
        if (!source) throw new Error('Missing source');
        const submitted = tasks.enqueue({
          taskType: 'source.sync',
          payload: { sourceId: source.id, trigger: 'manual' },
          idempotencyKey: `plugin:${source.id}`,
        });
        expect(await worker.engine.runOnce('source.sync')).toBe(true);
        expect(tasks.get(parseId(submitted.task.id, 'Task'))).toMatchObject({
          status: 'succeeded',
          errorCategory: null,
        });
      }
      const jobs = new SqliteJobQueryRepository(database.client, {
        scores: () => [],
        relation: () => ({
          sql: 'SELECT NULL AS content_id, NULL AS score WHERE 0',
          parameters: [],
        }),
      });
      const page = jobs.query({ page: 1, pageSize: 10 });
      expect(page.total).toBe(2);
      // 正文命中后仅回查当前页，越界时取最后一页，无命中时不返回计数占位行。
      expect(jobs.query({ search: '评测', page: 99, pageSize: 1 })).toMatchObject({
        total: 2,
        items: page.items.slice(1),
      });
      expect(jobs.query({ search: '无匹配内容', page: 1 })).toMatchObject({ total: 0, items: [] });
      expect(page.items.map((item) => item.companyName).sort()).toEqual([
        'energy',
        'manufacturing',
      ]);
      for (const job of page.items)
        expect(jobs.get(job.id)).toMatchObject({
          description: '负责 Agent 应用开发与评测。',
          status: 'active',
        });
      const web = new SqliteWebSourceRepository(database.client, undefined, composition.catalog);
      expect(web.list().map((source) => source.healthStatus)).toEqual(['healthy', 'healthy']);
      // 不支持卸载时，拒绝启动缺少来源的组合且不改动历史职位。
      expect(() => {
        assertSourceCatalogAvailable(database.client, []);
      }).toThrow(/Source plugin unavailable/);
      expect(jobs.query({ page: 1 }).total).toBe(2);
    } finally {
      database.close();
      await worker.close();
      await root.cleanup();
    }
  });
});
