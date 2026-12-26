import { MailConnectorRegistry } from '@jobhunter/recruitment/mail-contracts';
import { GmailConnector } from './gmail.js';
import { MicrosoftGraphConnector } from './graph.js';
import { ImapConnector } from './imap.js';
import type { mailOAuthClients } from './oauth.js';
import type { OAuthCredentialVault } from './oauth-mail-client.js';

/** 创建首批三种邮箱连接器的统一装配入口；凭据解析由应用传入。 */
export function createMailConnectorRegistry(
  vault: OAuthCredentialVault,
  oauth?: ReturnType<typeof mailOAuthClients>,
): MailConnectorRegistry {
  const registry = new MailConnectorRegistry();
  registry.register(new GmailConnector(vault, oauth?.gmail));
  registry.register(new MicrosoftGraphConnector(vault, oauth?.microsoftGraph));
  registry.register(new ImapConnector((ref) => vault.get(ref)));
  return registry;
}
