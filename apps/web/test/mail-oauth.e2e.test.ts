import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import {
  EncryptedFileCredentialVault,
  gmailClientSettings,
} from '@jobhunter/recruitment/mail-config';
import { createMailConnectorRegistry } from '@jobhunter/recruitment/mail-runtime';
import { exchangeOAuthCode } from '@jobhunter/recruitment/mail-oauth';
import { POST } from '../app/api/mailboxes/oauth/[provider]/start/route.js';
import { GET } from '../app/api/mailboxes/oauth/[provider]/callback/route.js';
import { mailOAuthRedirectUri } from '../src/server/mail-oauth-cookie.js';

const origin = 'http://127.0.0.1:3210';
const callback = origin + '/api/mailboxes/oauth/gmail/callback';
const configured = { clientId: 'test', redirectUri: callback };
const mailOAuth = {
  gmail: gmailClientSettings({ get: vi.fn(), putIfAbsent: vi.fn() }, configured, origin),
  microsoftGraph: {
    clientId: 'test',
    redirectUri: origin + '/api/mailboxes/oauth/microsoft-graph/callback',
    tenant: 'common',
  },
};
const container = { mailOAuth, services: { mailboxes: { createOAuth: vi.fn() } } };
vi.mock('../src/server/container.js', () => ({
  getWebContainer: () => container,
  getWebMutationContainer: () => container,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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

const web = {
  client_id: '123-fixture.apps.googleusercontent.com',
  client_secret: 'fixture-secret',
  redirect_uris: [callback],
  auth_uri: 'https://untrusted.example.test/auth',
};
const gmailContext = { params: Promise.resolve({ provider: 'gmail' }) };

/** 同一授权入口可选提交 Google 下载的 JSON，测试不经过真实 Google 服务。 */
function startGmail(body?: string): Promise<Response> {
  return POST(
    new Request(origin + '/api/mailboxes/oauth/gmail/start', {
      method: 'POST',
      headers: {
        origin,
        host: '127.0.0.1:3210',
        cookie: 'jobhunter_csrf=test',
        'x-jobhunter-csrf': 'test',
      },
      ...(body ? { body } : {}),
    }),
    gmailContext,
  );
}

it('拒绝覆盖已有配置，非法 JSON、错误类型、超限文件和不匹配的回调不创建授权', async () => {
  expect((await startGmail(JSON.stringify({ web }))).status).toBe(400);
  vi.spyOn(mailOAuth.gmail, 'read').mockResolvedValue(null);
  for (const body of [
    '{"fixture-secret"',
    'x'.repeat(32769),
    JSON.stringify({ installed: web }),
    JSON.stringify({ web: { ...web, redirect_uris: ['https://untrusted.example.test/'] } }),
  ]) {
    const response = await startGmail(body);
    expect(response.status).toBe(400);
    expect(response.headers.has('set-cookie')).toBe(false);
    expect(await response.text()).not.toContain(web.client_secret);
  }
});

it('仅在授权成功后加密保存 Gmail 客户端，重启和已运行的同步任务均可读取', async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(path.join(tmpdir(), 'jobhunter-gmail-import-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const options = { filePath: path.join(root, 'vault'), keyFilePath: path.join(root, 'key') };
  const vault = new EncryptedFileCredentialVault(options);
  const previous = mailOAuth.gmail;
  mailOAuth.gmail = gmailClientSettings(vault, null, origin);
  onTestFinished(() => {
    mailOAuth.gmail = previous;
  });
  const taskVault = new EncryptedFileCredentialVault(options);
  const connector = createMailConnectorRegistry(taskVault).get('gmail');
  for (const action of ['error=access_denied', 'code=test']) {
    const start = await startGmail(JSON.stringify({ web }));
    const text = await start.text();
    expect(text).not.toContain(web.client_secret);
    const url = new URL(
      (JSON.parse(text) as { data: { authorizationUrl: string } }).data.authorizationUrl,
    );
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('client_id')).toBe(web.client_id);
    expect(await mailOAuth.gmail.read()).toBeNull();
    const cookie = start.headers.get('set-cookie')?.split(';')[0] ?? '';
    const response = await GET(
      new Request(callback + '?' + action + '&state=' + (url.searchParams.get('state') ?? ''), {
        headers: { cookie },
      }),
      gmailContext,
    );
    expect(response.headers.get('location')).toBe(
      action.startsWith('error')
        ? '/settings?mailboxError=authorization_cancelled'
        : '/settings?mailboxConnected=gmail',
    );
  }
  expect(vi.mocked(exchangeOAuthCode).mock.lastCall?.[1].clientSecret).toBe(web.client_secret);
  expect(await readFile(options.filePath, 'utf8')).not.toContain(web.client_secret);
  mailOAuth.gmail = gmailClientSettings(new EncryptedFileCredentialVault(options), null, origin);
  expect(await (await startGmail()).text()).toContain(web.client_id);
  await expect(
    mailOAuth.gmail.saveVerified({ ...configured, clientId: web.client_id, clientSecret: 'other' }),
  ).rejects.toThrow();
  const credentialRef = 'os:jobhunter/mail/gmail-test';
  await vault.put(credentialRef, { accessToken: 'old', refreshToken: 'refresh', expiresAt: '1' });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ access_token: 'new' }))
    .mockResolvedValueOnce(Response.json({ labels: [] }));
  vi.stubGlobal('fetch', fetcher);
  await connector?.listFolders({ mailboxKey: 'gmail-test', credentialRef });
  const body = fetcher.mock.calls[0]?.[1]?.body;
  expect(body instanceof URLSearchParams && body.get('client_secret')).toBe(web.client_secret);
  expect((await taskVault.get(credentialRef)).accessToken).toBe('new');
});
