import { assertExamples } from '../../../../scripts/test/examples.js';
import { scanTaskProjection } from '@jobhunter/recruitment/persistence/scan-task-sql';
import { ProfilePlatformSearchProvider } from '@jobhunter/matching/profile-platform-search';
import { SqliteProfileDerivedDataManager } from '@jobhunter/matching/persistence/profile-derived-data-manager';
import { SqliteJobScoreReader } from '@jobhunter/matching/persistence/job-score-reader';
import { randomUUID } from 'node:crypto';
import { expect, vi } from 'vitest';
import {
  PlatformBrowsingService,
  createPlatformTaskHandler,
} from '@jobhunter/recruitment/platform-application/platforms';
import { WebPlatformService } from '@jobhunter/recruitment/platform-application/web-platforms';
import {
  HandlerRegistry,
  TaskService,
  WorkerEngine,
  RetryPolicy,
  ScheduleService,
} from '@jobhunter/common/tasks';
import { contentHash, parseId, SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import {
  platformDefinitions,
  type PlatformJobDetail,
} from '@jobhunter/recruitment/platform-contracts';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { makeCandidateProfile } from '@jobhunter/user/testing';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { SqliteCandidateProfileRepository } from '@jobhunter/user/persistence';
import { SqliteJobQueryRepository } from '@jobhunter/recruitment/persistence/job-query-repository';
import { SqlitePlatformRepository } from '@jobhunter/recruitment/persistence/platform-repository';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';

/** 仅上游为替身；真实资料、队列、Worker、平台入库及统一查询走完整链路。 */
assertExamples(['boss', 'zhilian', '51job', 'liepin'] as const)(
  '%s 从默认资料逐词搜索并在正式库合并去重',
  async (provider) => {
    const root = await createTemporaryDataRoot('platform-profile-search-');
    const db = openSqliteDatabase({ dataRoot: root.path });
    const ids = new SystemIdGenerator();
    const profiles = new SqliteCandidateProfileRepository(
      db.client,
      new SqliteProfileDerivedDataManager(db.client),
    );
    const repository = new SqlitePlatformRepository(db.client, provider);
    const queue = new SqliteTaskRepository(db.client);
    const registry = new HandlerRegistry();
    let now = 1000;
    const dependencies = { queue, ids, clock: { now: () => utcInstant(now) } };
    /** 两词共享同一个稳定身份，详情调用与列表样本构造分开计数。 */
    const detail = (id: string): PlatformJobDetail => ({
      externalJobId: id,
      externalCompanyId: 'company',
      title: '软件工程师',
      company: id === 'blocked' ? '已屏蔽企业' : '测试企业',
      city: '上海',
      salary: '',
      experience: '',
      education: '',
      sourceUrl: platformDefinitions[provider].baseUrl + '/fixture',
      description: '完整测试职位正文。',
    });
    const details = vi.fn((id: string) => Promise.resolve(detail(id)));
    const disconnect = vi.fn();
    const keywordCalls: string[] = [];
    const service = new PlatformBrowsingService(
      {
        connect: (input) => {
          const keyword = input.search?.keyword;
          if (!keyword) throw new Error('Missing keyword');
          keywordCalls.push(keyword);
          let page = 0;
          return Promise.resolve({
            disconnect,
            readDetail: details,
            readNext: () => {
              page++;
              const names =
                page === 1
                  ? ['shared', 'blocked', keyword === '算法工程师' ? 'first' : 'second']
                  : [keyword === '算法工程师' ? 'next-first' : 'next-second'];
              const candidates = names.map((id) => {
                const { description, ...candidate } = detail(id);
                void description;
                return candidate;
              });
              return Promise.resolve({ candidates, hasMore: page === 1 });
            },
          });
        },
      },
      repository,
      () => now,
      new ProfilePlatformSearchProvider(profiles),
    );
    registry.register(createPlatformTaskHandler(provider, service));
    const tasks = new TaskService(dependencies, registry);
    const web = new WebPlatformService(
      repository,
      tasks,
      provider,
      new ProfilePlatformSearchProvider(profiles),
    );
    const worker = new WorkerEngine({
      queue,
      registry,
      clock: dependencies.clock,
      retryPolicy: new RetryPolicy({ next: () => 0.5 }),
      scheduleService: new ScheduleService(dependencies, registry),
      options: { workerId: 'profile-search-test' },
    });
    try {
      // 1、无资料时只投影修正提示；不会凭空加入实验关键词。
      expect(web.snapshot().profileSearch?.keywords).toEqual([]);
      expect(typeof web.snapshot().profileSearch?.error).toBe('string');
      for (const [index, roles] of [
        ['算法工程师', 'Agent开发工程师'],
        ['不应使用的第二份资料'],
      ].entries()) {
        const profileId = parseId(ids.generate(), 'CandidateProfile');
        const profile = makeCandidateProfile({
          targetRoles: ['研发'],
          intendedRoles: roles,
          preferences: {
            ...makeCandidateProfile().preferences,
            platformFilters: {
              blockedCompanies: ['已屏蔽企业'],
              excludedTitleTerms: [],
              recruitmentCategories: [],
              minMonthlySalary: null,
              maxMonthlySalary: null,
            },
          },
        });
        profiles.createProfile({
          id: profileId,
          name: '测试资料',
          createdAt: utcInstant(index + 1),
          updatedAt: utcInstant(index + 1),
        });
        profiles.appendVersion({
          expectedCurrentVersionId: null,
          version: {
            id: parseId(ids.generate(), 'ProfileVersion'),
            profileId,
            versionNo: 1,
            resumeDocumentId: null,
            agentRunId: null,

            effective: profile,

            contentHash: contentHash(profile),
            isCurrent: true,
            isCandidate: false,
            baseVersionId: null,
            createdAt: utcInstant(index + 1),
          },
        });
      }
      expect(web.snapshot().profileSearch).toEqual({
        keywords: ['算法工程师', 'Agent开发工程师'],
        error: null,
      });
      // 2、Web 发布同一个有界动作，经 Worker 真实写入；跨词共享职位只保存一次。
      for (let round = 0; round < 2; round++) {
        // 每次手动获取产生新代次，任务列表按真实发布顺序投影最近一次。
        now++;
        details.mockClear();
        const task = web.mutate({
          command: { action: 'acquire', generation: repository.generation(), profileSearch: true },
          idempotencyToken: randomUUID(),
        });
        expect(await worker.runOnce('platform.' + provider)).toBe(true);
        const record = tasks
          .list({ taskType: 'platform.' + provider })
          .find((row) => row.id === task.taskId);
        expect(record?.status).toBe('succeeded');
        expect(repository.snapshot()?.status).toBe('disconnected');
        expect(disconnect).toHaveBeenCalledTimes((round + 1) * 2);
        expect(record?.result).toMatchObject({
          savedCount: round === 0 ? 3 : 2,
          searchKeywords: ['算法工程师', 'Agent开发工程师'],
          hasMore: round === 0,
        });
        expect(details).toHaveBeenCalledTimes(round === 0 ? 3 : 2);
        expect(details.mock.calls.map(([id]) => id)).not.toContain('blocked');
        expect(repository.verifyObservedBatch(task.taskId, round === 0 ? 3 : 2)).toBe(true);
      }
      expect(keywordCalls).toEqual([
        '算法工程师',
        'Agent开发工程师',
        '算法工程师',
        'Agent开发工程师',
      ]);
      expect(web.snapshot().task?.progress?.replayedBatches).toBe(1);
      expect(web.snapshot().batch).not.toHaveProperty('searchBatches');
      expect(web.snapshot().batch).not.toHaveProperty('candidates');
      // 3、统一职位查询只显示本平台数据，官网同步和缺失计数完全不变。
      const query = new SqliteJobQueryRepository(db.client, new SqliteJobScoreReader(db.client));
      expect(query.query({ sourceKind: 'platform', providerKey: provider }).items).toHaveLength(5);
      expect(query.query({ sourceKind: 'official' }).items).toHaveLength(0);
      expect(db.client.prepare(`SELECT count(*) FROM ${scanTaskProjection}`).pluck().get()).toBe(0);
      expect(db.client.prepare('SELECT sum(missing_count) FROM jobs').pluck().get()).toBe(0);
      expect(db.client.pragma('foreign_key_check')).toEqual([]);
    } finally {
      await worker.shutdown();
      service.close();
      db.close();
      await root.cleanup();
    }
  },
);
