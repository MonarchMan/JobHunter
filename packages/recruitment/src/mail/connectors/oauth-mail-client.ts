import { MailConnectorError, type MailboxReadContext } from '@jobhunter/recruitment/mail-contracts';
import { refreshOAuthToken, type OAuthClientConfig } from './oauth.js';
import { readImportedGmailClient } from './gmail-client.js';
import { requestJson } from './shared.js';

/** 续期仅能替换仍有效的引用，不能新建、恢复或删除邮箱。 */
export interface OAuthCredentialVault {
  get(ref: string): Promise<Readonly<Record<string, string>>>;
  replaceIfCurrent(
    ref: string,
    expectedAccessToken: string,
    values: Readonly<Record<string, string>>,
  ): Promise<boolean>;
}

/** 每个连接器实例合并同一凭据的并发续期，任务之间由邮箱并发键隔离。 */
export class OAuthMailClient {
  readonly #refreshes = new Map<string, Promise<string>>();

  readonly #provider: 'gmail' | 'microsoft-graph';
  readonly #vault: OAuthCredentialVault;
  readonly #config: OAuthClientConfig | null;

  public constructor(
    provider: 'gmail' | 'microsoft-graph',
    vault: OAuthCredentialVault,
    config?: OAuthClientConfig | null,
  ) {
    this.#provider = provider;
    this.#vault = vault;
    this.#config = config ?? null;
  }

  /** 分页和单封读取逐请求检查令牌，401 仅允许重放一次只读请求。 */
  public async get<T>(url: string | URL, context: MailboxReadContext): Promise<T> {
    const graph = this.#provider === 'microsoft-graph';
    // 增量链接来自远端或本地游标，禁止把令牌发送到其他站点。
    if (
      !URL.canParse(String(url)) ||
      new URL(url).origin !==
        (graph ? 'https://graph.microsoft.com' : 'https://gmail.googleapis.com')
    )
      throw new MailConnectorError('cursor_invalid', 'Invalid mailbox API origin.');
    const request = (token: string): Promise<T> => {
      if (context.signal?.aborted)
        throw new MailConnectorError('cancelled', 'Mailbox read cancelled.');
      return requestJson<T>(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(graph ? { Prefer: 'IdType="ImmutableId"' } : {}),
        },
        redirect: 'error',
        ...(context.signal ? { signal: context.signal } : {}),
        timeoutMs: context.timeoutMs ?? 30_000,
      });
    };
    const token = await this.#token(context);
    try {
      return await request(token);
    } catch (error) {
      if (!(error instanceof MailConnectorError) || error.category !== 'authentication_required')
        throw error;
      return request(await this.#token(context, token));
    }
  }

  /** 旧请求迟到的 401 可复用已轮换的令牌，无需再次向供应商换取。 */
  async #token(context: MailboxReadContext, rejected?: string): Promise<string> {
    const ref = context.credentialRef;
    const current = await this.#vault.get(ref);
    if (context.signal?.aborted)
      throw new MailConnectorError('cancelled', 'Mailbox read cancelled.');
    const pending = this.#refreshes.get(ref);
    if (pending) return pending;
    const token = current.accessToken;
    if (!token) throw new MailConnectorError('authentication_required', 'Missing mailbox token.');
    if (
      token !== rejected &&
      (!current.expiresAt || Number(current.expiresAt) > Date.now() + 60_000)
    )
      return token;
    // 已发起的刷新独立于单个读请求的取消，确保供应商轮换后的凭据得到保存。
    const refresh = this.#refresh(ref, current, token);
    this.#refreshes.set(ref, refresh);
    try {
      return await refresh;
    } finally {
      this.#refreshes.delete(ref);
    }
  }

  /** 刷新仅覆盖令牌相关字段，保留已验证邮箱地址和供应商省略的刷新令牌、授权范围。 */
  async #refresh(
    ref: string,
    current: Readonly<Record<string, string>>,
    token: string,
  ): Promise<string> {
    if (!current.refreshToken)
      throw new MailConnectorError('authentication_required', 'Mailbox authorization is required.');
    const config =
      this.#config ??
      (this.#provider === 'gmail' ? await readImportedGmailClient(this.#vault) : null);
    if (!config) throw new MailConnectorError('invalid_config', 'Missing OAuth client.');
    const next = await refreshOAuthToken(this.#provider, config, current.refreshToken);
    const values: Record<string, string> = {
      ...current,
      accessToken: next.accessToken,
      refreshToken: next.refreshToken ?? current.refreshToken,
      ...(next.scope ? { scope: next.scope } : {}),
      tokenType: next.tokenType,
    };
    if (next.expiresAt === null) delete values.expiresAt;
    else values.expiresAt = String(next.expiresAt);
    if (await this.#vault.replaceIfCurrent(ref, token, values)) return next.accessToken;
    const latest = await this.#vault.get(ref);
    if (!latest.accessToken)
      throw new MailConnectorError('authentication_required', 'Mailbox authorization changed.');
    return latest.accessToken;
  }
}
