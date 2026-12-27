import { expect, it, vi } from 'vitest';
import { QueryObserver } from '@tanstack/react-query';
import { RevisionRegistry, revisionScopes } from '@jobhunter/common/data-revisions';
import { changedScopes, canonicalSearch, createPageClient } from '../src/client/query-client.js';
import { GET } from '../app/api/data-revisions/route.js';

it('筛选键忽略顺序和空值，保留第一个值、平台和分页', () => {
  expect(canonicalSearch('q=first&provider=&q=second&page=2&source=platform')).toBe(
    'page=2&q=first&source=platform',
  );
  const registry = new RevisionRegistry();
  const first = registry.snapshot();
  registry.invalidate(['tasks', 'tasks']);
  expect(changedScopes(first, registry.snapshot())).toEqual(['tasks']);
  expect(changedScopes(first, new RevisionRegistry().snapshot())).toEqual(revisionScopes);
});

it('连续切换五百次只保留最近的十二组职位，超大查询离开视图后回收', async () => {
  const client = createPageClient(2048);
  const cache = client.getQueryCache();
  for (let index = 0; index < 500; index++) {
    client.setQueryData(['jobs', index], { title: '职位' });
    await Promise.resolve();
  }
  expect(cache.getAll().map((query) => query.queryKey[1])).toEqual(
    Array.from({ length: 12 }, (_, i) => 488 + i),
  );
  const active = new QueryObserver(client, {
    queryKey: ['tasks'],
    initialData: '面'.repeat(1000),
    enabled: false,
  });
  const release = active.subscribe(() => undefined);
  await Promise.resolve();
  expect(cache.getAll()).toHaveLength(1);
  expect(cache.getAll()[0]?.queryKey).toEqual(['tasks']);
  release();
  await Promise.resolve();
  expect(cache.getAll()).toHaveLength(0);
});

const { revisions } = vi.hoisted(() => ({ revisions: vi.fn<RevisionRegistry['wait']>() }));
vi.mock('../src/server/shared-web-runtime.js', () => ({
  getSharedWebRuntime: () => Promise.resolve({ revisions }),
}));

it('密集写入合并宿主读取，最后一帧保留所有变化分区，取消后不再读取', async () => {
  const registry = new RevisionRegistry();
  revisions.mockImplementation(registry.wait.bind(registry));
  const response = await GET(new Request('http://localhost/api/data-revisions'));
  if (!response.body) throw new Error('变更订阅未创建响应流');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    expect((await reader.read()).value).toContain(JSON.stringify(registry.snapshot()));
    registry.invalidate(['tasks']);
    await reader.read();
    for (let i = 0; i < 100; i++) registry.invalidate(['matching']);
    registry.invalidate(['jobs']);
    expect(revisions).toHaveBeenCalledTimes(2);
    expect((await reader.read()).value).toContain(JSON.stringify(registry.snapshot()));
    expect(revisions).toHaveBeenCalledTimes(3);
  } finally {
    await reader.cancel();
  }
});
