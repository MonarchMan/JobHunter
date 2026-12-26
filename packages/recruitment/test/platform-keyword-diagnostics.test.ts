import { expect, it, vi } from 'vitest';
import { PlatformError } from '@jobhunter/recruitment/platform-contracts';
import { connectPlatformProfileSearch } from '../src/platform/application/platform-profile-search.js';
import {
  platformResponseText,
  withPlatformResponseDiagnostics,
} from '../src/platform/application/response-diagnostics.js';

it('同一批次的后续关键词本地失败时不记录上一词成功响应', async () => {
  const signal = new AbortController().signal;
  const failure = new PlatformError('session_unavailable', null, 'next_page_control_unavailable');
  const write = vi.fn().mockResolvedValue(undefined);
  const session = await connectPlatformProfileSearch(
    {
      connect: ({ search }) =>
        Promise.resolve({
          readNext: () => {
            if (search?.keyword === '第二词') return Promise.reject(failure);
            platformResponseText(new Response(), [Buffer.from('{"status":"ok"}')]);
            return Promise.resolve({ candidates: [], hasMore: false });
          },
          readDetail: vi.fn(),
          disconnect: vi.fn(),
        }),
    },
    { profileVersionId: 'fixture', keywords: ['第一词', '第二词'] },
    {},
    signal,
  );
  await expect(withPlatformResponseDiagnostics(() => session.readNext(signal), write)).rejects.toBe(
    failure,
  );
  expect(write).not.toHaveBeenCalled();
  session.disconnect();
});
