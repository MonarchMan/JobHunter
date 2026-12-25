import { expect, it, vi } from 'vitest';
import { RevisionRegistry } from '@jobhunter/common/data-revisions';
import { GET } from '../app/api/data-revisions/route.js';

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
