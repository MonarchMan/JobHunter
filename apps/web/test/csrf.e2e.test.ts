import { describe, expect, it, vi } from 'vitest';
import { mutationHeaders } from '../src/client/csrf.js';
import { issueCsrfResponse, verifyMutationRequest } from '../src/server/csrf.js';

describe('Web mutation protection', () => {
  it('同时加载邮箱目录和保存设置只签发一次令牌，后续操作和失败重试会重新签发', async () => {
    const issue = vi.fn(() => Promise.resolve(issueCsrfResponse()));
    vi.stubGlobal('fetch', issue);
    try {
      const [folders, save] = await Promise.all([mutationHeaders(false), mutationHeaders()]);
      expect(issue).toHaveBeenCalledOnce();
      expect(folders['x-jobhunter-csrf']).toBeTruthy();
      expect(save).toEqual({ ...folders, 'content-type': 'application/json' });
      expect(folders).not.toHaveProperty('content-type');
      issue.mockRejectedValueOnce(new Error('offline'));
      await expect(mutationHeaders()).rejects.toThrow('offline');
      const retry = await mutationHeaders(false);
      expect(retry['x-jobhunter-csrf']).not.toBe(folders['x-jobhunter-csrf']);
      expect(issue).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('requires matching SameSite token and loopback Origin', async () => {
    const issued = issueCsrfResponse();
    const body = (await issued.json()) as { readonly data: { readonly token: string } };
    const cookie = issued.headers.get('set-cookie');
    expect(cookie?.toLowerCase()).toContain('samesite=strict');
    expect(
      verifyMutationRequest(
        new Request('http://127.0.0.1:3210/api/profile', {
          method: 'PATCH',
          headers: {
            origin: 'http://localhost:3210',
            cookie: cookie ?? '',
            'x-jobhunter-csrf': body.data.token,
          },
        }),
      ),
    ).toBe(true);
    expect(
      verifyMutationRequest(
        new Request('http://127.0.0.1:3210/api/profile', {
          method: 'PATCH',
          headers: {
            origin: 'https://attacker.example',
            cookie: cookie ?? '',
            'x-jobhunter-csrf': body.data.token,
          },
        }),
      ),
    ).toBe(false);
  });
});
