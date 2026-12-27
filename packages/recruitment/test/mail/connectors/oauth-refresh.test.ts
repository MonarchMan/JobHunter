import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MailboxConnector } from '@jobhunter/recruitment/mail-contracts';
import { createMailConnectorRegistry } from '../../../src/mail/connectors/factory.js';

const context = { mailboxKey: 'fixture', credentialRef: 'fixture-ref' };
const redirectUri = 'http://localhost:3210/callback';
const fetcher = vi.fn<typeof fetch>();
let stored: Readonly<Record<string, string>>;

/** 模拟凭据库的条件更新，只有旧令牌未被替换时才允许覆盖。 */
const replaceIfCurrent = vi.fn(
  (ref: string, expected: string, values: Readonly<Record<string, string>>) => {
    if (ref !== context.credentialRef || stored.accessToken !== expected)
      return Promise.resolve(false);
    stored = values;
    return Promise.resolve(true);
  },
);

/** 按调用顺序还原请求，统一检查 URL、表单和请求头。 */
function request(index: number): Request {
  const call = fetcher.mock.calls[index];
  if (!call) throw new Error('Missing OAuth request.');
  return new Request(...call);
}

/** 只替换网络和凭据存储，授权与邮箱请求使用正式连接器。 */
function mailbox(provider: 'gmail' | 'microsoft-graph', lifetimeMs: number): MailboxConnector {
  stored = {
    address: 'candidate@example.test',
    accessToken: 'old-access',
    refreshToken: 'old-refresh',
    expiresAt: String(Date.now() + lifetimeMs),
    tokenType: 'Bearer',
  };
  vi.stubGlobal('fetch', fetcher);
  const registry = createMailConnectorRegistry(
    { get: () => Promise.resolve(stored), replaceIfCurrent },
    {
      gmail: { clientId: 'gmail-id', clientSecret: 'gmail-secret', redirectUri },
      microsoftGraph: { clientId: 'graph-id', tenant: 'common', redirectUri },
    },
  );
  const connector = registry.get(provider);
  if (!connector) throw new Error('Missing mailbox connector.');
  return connector;
}

afterEach(() => {
  vi.unstubAllGlobals();
  fetcher.mockReset();
  replaceIfCurrent.mockClear();
});

describe('mailbox OAuth refresh', () => {
  it('reuses a valid access token', async () => {
    const gmail = mailbox('gmail', 3_600_000);
    fetcher.mockResolvedValueOnce(Response.json({ labels: [] }));
    await gmail.listFolders(context);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(request(0).headers.get('Authorization')).toBe('Bearer old-access');
    expect(replaceIfCurrent).not.toHaveBeenCalled();
  });

  it('deduplicates concurrent Gmail refreshes and preserves the original refresh token', async () => {
    const gmail = mailbox('gmail', 5_000);
    fetcher
      .mockResolvedValueOnce(Response.json({ access_token: 'new-access', expires_in: 3600 }))
      .mockResolvedValueOnce(Response.json({ labels: [] }))
      .mockResolvedValueOnce(Response.json({ labels: [] }));
    await Promise.all([gmail.healthCheck(context), gmail.listFolders(context)]);
    expect(fetcher).toHaveBeenCalledTimes(3);
    const refresh = request(0);
    expect(refresh.url).toBe('https://oauth2.googleapis.com/token');
    const form = new URLSearchParams(await refresh.text());
    expect(form.get('grant_type')).toBe('refresh_token');
    expect(form.get('refresh_token')).toBe('old-refresh');
    expect(form.get('client_secret')).toBe('gmail-secret');
    for (const index of [1, 2])
      expect(request(index).headers.get('Authorization')).toBe('Bearer new-access');
    expect(replaceIfCurrent).toHaveBeenCalledTimes(1);
    expect(stored).toMatchObject({
      address: 'candidate@example.test',
      accessToken: 'new-access',
      refreshToken: 'old-refresh',
    });
    expect(Number(stored.expiresAt)).toBeGreaterThan(Date.now() + 3_000_000);
  });

  it('rotates Graph tokens after a 401 and stops on a second 401', async () => {
    const graph = mailbox('microsoft-graph', 3_600_000);
    fetcher
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(
        Response.json({
          access_token: 'new-access',
          refresh_token: 'rotated',
          expires_in: 3600,
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(graph.listFolders(context)).rejects.toMatchObject({
      category: 'authentication_required',
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
    const refresh = request(1);
    expect(refresh.url).toBe('https://login.microsoftonline.com/common/oauth2/v2.0/token');
    const form = new URLSearchParams(await refresh.text());
    expect(form.get('client_id')).toBe('graph-id');
    expect(form.has('client_secret')).toBe(false);
    expect(request(2).headers.get('Authorization')).toBe('Bearer new-access');
    expect(stored).toMatchObject({
      address: 'candidate@example.test',
      accessToken: 'new-access',
      refreshToken: 'rotated',
    });
  });

  it('replays only the rejected Graph page with the renewed token', async () => {
    const graph = mailbox('microsoft-graph', 3_600_000);
    const next = 'https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta?page=2';
    fetcher
      .mockResolvedValueOnce(Response.json({ value: [{ id: 'first' }], '@odata.nextLink': next }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ access_token: 'renewed', expires_in: 3600 }))
      .mockResolvedValueOnce(
        Response.json({ value: [{ id: 'second' }], '@odata.deltaLink': next }),
      );
    const keys: string[] = [];
    for await (const page of graph.discoverChanges(context, {
      mailboxKey: context.mailboxKey,
      folders: ['inbox'],
      lookbackDays: 30,
      cursor: null,
    }))
      keys.push(...page.messages.map((message) => message.externalMessageKey));
    expect(keys).toEqual(['first', 'second']);
    expect(request(1).url).toBe(next);
    expect(request(3).url).toBe(next);
    expect(request(3).headers.get('Authorization')).toBe('Bearer renewed');
  });

  it.each(['authentication_required', 'network_temporary'])(
    'leaves credentials intact on %s',
    async (category) => {
      const gmail = mailbox('gmail', -1);
      if (category === 'authentication_required')
        fetcher.mockResolvedValueOnce(Response.json({ error: 'invalid_grant' }, { status: 400 }));
      else fetcher.mockRejectedValueOnce(new TypeError('network offline'));
      await expect(gmail.healthCheck(context)).rejects.toMatchObject({ category });
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(replaceIfCurrent).not.toHaveBeenCalled();
    },
  );
});
