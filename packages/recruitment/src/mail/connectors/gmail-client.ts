import {
  CredentialNotFoundError,
  type CredentialVault,
} from '@jobhunter/recruitment/mail-contracts';
import { z } from 'zod';
import type { EncryptedFileCredentialVault } from './encrypted-file-credential-vault.js';
import type { OAuthClientConfig } from './oauth.js';

// 客户端属于本机安装，与每个邮箱独立的访问令牌分开保存。
const clientRef = 'os:jobhunter/mail/google-oauth-client';
const clientSchema = z.object({
  clientId: z
    .string()
    .max(512)
    .regex(/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/),
  clientSecret: z
    .string()
    .max(512)
    .regex(/^[\x21-\x7e]+$/),
});
const downloadSchema = z.object({
  web: z.object({
    client_id: clientSchema.shape.clientId,
    client_secret: clientSchema.shape.clientSecret,
    redirect_uris: z.array(z.string()).min(1),
  }),
});

/** 导入只接受 Google Web 客户端。端点和实际回调始终由应用决定。 */
export function parseGmailClientDownload(
  input: unknown,
  redirectUri: string,
): OAuthClientConfig | { error: string } {
  const web = downloadSchema.safeParse(input).data?.web;
  if (!web) return { error: '请选择 Google 下载的 Web 应用客户端 JSON 文件。' };
  if (!web.redirect_uris.includes(redirectUri))
    return { error: '请在 Google 添加当前回调地址，重新下载并导入 JSON。' };
  return { clientId: web.client_id, clientSecret: web.client_secret, redirectUri };
}

/** 按需读取，确保导入之前已创建的同步任务和目录连接器也能续期。 */
export async function readImportedGmailClient(
  vault: Pick<CredentialVault, 'get'>,
): Promise<z.infer<typeof clientSchema> | null> {
  try {
    return clientSchema.parse(await vault.get(clientRef));
  } catch (error) {
    if (error instanceof CredentialNotFoundError) return null;
    throw error;
  }
}

/** 回调地址由本机服务决定，客户端密钥不得进入页面快照。 */
export interface GmailClientSettings {
  readonly redirectUri: string;
  read(): Promise<OAuthClientConfig | null>;
  saveVerified(client: OAuthClientConfig): Promise<void>;
}

/** Web 只对未配置的安装开放导入，环境提供的客户端始终优先。 */
export function gmailClientSettings(
  vault: Pick<EncryptedFileCredentialVault, 'get' | 'putIfAbsent'>,
  configured: OAuthClientConfig | null,
  webBaseUrl: string,
): GmailClientSettings {
  const redirectUri = webBaseUrl + '/api/mailboxes/oauth/gmail/callback';
  return {
    redirectUri,
    async read(): Promise<OAuthClientConfig | null> {
      if (configured) return configured;
      const client = await readImportedGmailClient(vault);
      return client && { ...client, redirectUri };
    },
    async saveVerified(client: OAuthClientConfig): Promise<void> {
      if (configured || !(await vault.putIfAbsent(clientRef, clientSchema.parse(client))))
        throw new Error('Gmail client already configured.');
    },
  };
}
