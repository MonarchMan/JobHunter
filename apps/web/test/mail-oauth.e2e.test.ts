import { expect, it, vi } from 'vitest';
import { exchangeOAuthCode } from '@jobhunter/recruitment/mail-oauth';
import { POST } from '../app/api/mailboxes/oauth/[provider]/start/route.js';
import { GET } from '../app/api/mailboxes/oauth/[provider]/callback/route.js';
import { mailOAuthRedirectUri } from '../src/server/mail-oauth-cookie.js';

vi.mock('../src/server/container.js', () => {
  const container = {
    mailOAuth: {
      gmail: {
        clientId: 'test',
        redirectUri: 'http://127.0.0.1:3210/api/mailboxes/oauth/gmail/callback',
      },
      microsoftGraph: {
        clientId: 'test',
        redirectUri: 'http://127.0.0.1:3210/api/mailboxes/oauth/microsoft-graph/callback',
        tenant: 'common',
      },
    },
    services: { mailboxes: { createOAuth: vi.fn() } },
  };
  return { getWebContainer: () => container, getWebMutationContainer: () => container };
});

vi.mock('@jobhunter/recruitment/mail-oauth', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  exchangeOAuthCode: vi.fn().mockResolvedValue({ accessToken: 'test' }),
  fetchOAuthMailboxAddress: vi.fn().mockResolvedValue('test@example.com'),
}));

it.each(
  ['gmail', 'microsoft-graph'].flatMap((provider) =>
    ['localhost:3210', '127.0.0.1:3210'].map((host) => ({ provider, host })),
  ),
)('保持 $provider 在 $host 的回调地址一致，验证只读授权范围', async ({ provider, host }) => {
  // Next.js 将 URL 规范化为 localhost，浏览器实际访问的地址保留在 Host 中。
  const base = 'http://localhost:3210/api/mailboxes/oauth/' + provider;
  const context = { params: Promise.resolve({ provider }) };
  const start = await POST(
    new Request(base + '/start', {
      method: 'POST',
      headers: {
        host,
        origin: 'http://' + host,
        cookie: 'jobhunter_csrf=test',
        'x-jobhunter-csrf': 'test',
      },
    }),
    context,
  );
  const { data } = (await start.json()) as { data: { authorizationUrl: string } };
  const params = new URL(data.authorizationUrl).searchParams;
  const redirectUri = 'http://' + host + '/api/mailboxes/oauth/' + provider + '/callback';
  expect(params.get('redirect_uri')).toBe(redirectUri);
  expect(new Set(params.get('scope')?.split(' '))).toEqual(
    new Set(
      provider === 'gmail'
        ? ['https://www.googleapis.com/auth/gmail.readonly']
        : ['openid', 'offline_access', 'User.Read', 'Mail.Read'],
    ),
  );
  const cookie = start.headers.get('set-cookie')?.split(';')[0] ?? '';
  const callback = await GET(
    new Request(base + '/callback?code=test&state=' + (params.get('state') ?? ''), {
      headers: { host, cookie },
    }),
    context,
  );
  expect(vi.mocked(exchangeOAuthCode).mock.lastCall?.[1].redirectUri).toBe(redirectUri);
  expect(callback.headers.get('location')).toBe('/settings?mailboxConnected=' + provider);
});

it('不接受其他主机或端口覆盖配置的回调地址', () => {
  const configured = 'http://127.0.0.1:3210/callback';
  for (const host of ['example.org:3210', 'localhost:9090']) {
    expect(mailOAuthRedirectUri(new Request(configured, { headers: { host } }), configured)).toBe(
      configured,
    );
  }
});
