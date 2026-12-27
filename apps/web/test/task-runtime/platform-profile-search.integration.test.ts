import { assertExamples } from '../../../../scripts/test/examples.js';
import { builtinPlatformPlugins } from '@jobhunter/recruitment/platform-connectors';
import { platformFixture } from '../fixtures/platform.js';
import { seedProfile } from '../fixtures/database.js';
import { onTestFinished, expect, vi } from 'vitest';
import {
  platformDefinitions,
  type PlatformJobDetail,
} from '@jobhunter/recruitment/platform-contracts';
import { makeCandidateProfile } from '@jobhunter/user/testing';
import { SqlitePlatformRepository } from '@jobhunter/recruitment/persistence/platform-repository';
/** 仅上游为替身；真实资料、队列、Worker、平台入库及统一查询走完整链路。 */
assertExamples(['boss', 'zhilian', '51job', 'liepin'] as const)(
  '%s 从默认资料逐词搜索并在正式库合并去重',
  async (provider) => {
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
    const mock = vi
      .spyOn(builtinPlatformPlugins[provider].Provider.prototype, 'connect')
      .mockImplementation((input) => {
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
      });
    onTestFinished(() => {
      mock.mockRestore();
    });
    const { db, web, services, jobs, run, checkIsolation } = await platformFixture(provider);
    const repository = new SqlitePlatformRepository(db.client, provider);
    const acquire = (): ReturnType<typeof run> =>
      run({ action: 'acquire', generation: repository.generation(), profileSearch: true });
    // 1、无资料时只投影修正提示；不会凭空加入实验关键词。
    expect(web.snapshot().profileSearch?.keywords).toEqual([]);
    expect(typeof web.snapshot().profileSearch?.error).toBe('string');
    const roles = ['算法工程师', 'Agent开发工程师'];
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
    seedProfile(db.client, profile);
    expect(web.snapshot().profileSearch).toEqual({
      keywords: ['算法工程师', 'Agent开发工程师'],
      error: null,
    });
    // 2、Web 发布同一个有界动作，经 Worker 真实写入；跨词共享职位只保存一次。
    for (let round = 0; round < 2; round++) {
      details.mockClear();
      const task = await acquire();
      expect(repository.snapshot()?.status).toBe('disconnected');
      expect(disconnect).toHaveBeenCalledTimes((round + 1) * 2);
      expect(task).toMatchObject({
        savedCount: round === 0 ? 3 : 2,
        searchKeywords: ['算法工程师', 'Agent开发工程师'],
        hasMore: round === 0,
      });
      expect(details).toHaveBeenCalledTimes(round === 0 ? 3 : 2);
      expect(details.mock.calls.map(([id]) => id)).not.toContain('blocked');
      expect(repository.verifyObservedBatch(task.taskId, round === 0 ? 3 : 2)).toBe(true);
    }
    expect(keywordCalls).toEqual([...roles, ...roles]);
    const history = vi.spyOn(services.tasks, 'list');
    expect(web.snapshot().task?.progress?.replayedBatches).toBe(1);
    expect(web.snapshot().batch).not.toHaveProperty('searchBatches');
    expect(web.snapshot().batch).not.toHaveProperty('candidates');
    expect(history).not.toHaveBeenCalled();
    // 用相同搜索词新建一版资料，前一版本的游标不能继续。
    if (provider === 'boss') {
      const { webProfiles } = services;
      const profileId = '018f0000-0000-7000-8000-000000000601';
      webProfiles.mutate({
        kind: 'replace',
        profileId,
        expectedVersionId: webProfiles.get(profileId).current.id,
        profile: { ...profile, yearsOfExperience: 5 },
      });
      expect((await acquire()).savedCount).toBe(3);
    }
    // 3、统一职位查询只显示本平台数据，官网同步和缺失计数完全不变。
    expect(jobs.query({ sourceKind: 'platform', providerKey: provider }).items).toHaveLength(5);
    expect(jobs.query({ sourceKind: 'official' }).items).toHaveLength(0);
    checkIsolation();
  },
);
