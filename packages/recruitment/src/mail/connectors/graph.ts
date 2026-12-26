import {
  MailConnectorError,
  externalMailMessageRefSchema,
  externalMailMessageSchema,
  type ExternalMailMessage,
  type ExternalMailMessageRef,
  type MailChangePage,
  type MailChangeRequest,
  type MailFolder,
  type MailHealthResult,
  type MailboxConnector,
  type MailboxReadContext,
} from '@jobhunter/recruitment/mail-contracts';
import { safeMessage, safeRef } from './shared.js';
import { OAuthMailClient, type OAuthCredentialVault } from './oauth-mail-client.js';
import type { OAuthClientConfig } from './oauth.js';
import { graphConnectorMetadata } from './metadata.js';

interface GraphPage<T> {
  value?: T[];
  '@odata.nextLink'?: string;
  '@odata.deltaLink'?: string;
}
interface GraphMessage {
  id: string;
  immutableId?: string;
  changeKey?: string;
  receivedDateTime?: string;
  subject?: string;
  webLink?: string;
  parentFolderId?: string;
  conversationId?: string;
  from?: { emailAddress?: { name?: string; address?: string } };
  body?: { contentType?: string; content?: string };
  bodyPreview?: string;
}

/** Microsoft Graph 文件夹级 delta 连接器，使用 ImmutableId 避免文件夹移动改变身份。 */
export class MicrosoftGraphConnector implements MailboxConnector {
  public readonly metadata = graphConnectorMetadata;
  readonly #client: OAuthMailClient;
  readonly #baseUrl = 'https://graph.microsoft.com/v1.0/me';

  public constructor(vault: OAuthCredentialVault, config?: OAuthClientConfig | null) {
    this.#client = new OAuthMailClient(this.metadata.providerKey, vault, config);
  }

  public async listFolders(context: MailboxReadContext): Promise<readonly MailFolder[]> {
    const result = await this.#client.get<
      GraphPage<{ id: string; displayName?: string; isHidden?: boolean }>
    >(`${this.#baseUrl}/mailFolders?$select=id,displayName,isHidden`, context);
    return (result.value ?? [])
      .filter((folder) => !folder.isHidden)
      .map((folder) => ({
        id: folder.id,
        displayName: folder.displayName ?? folder.id,
        kind: folder.displayName?.toLowerCase() === 'inbox' ? 'inbox' : 'user',
        selectable: true,
      }));
  }

  public async *discoverChanges(
    context: MailboxReadContext,
    request: MailChangeRequest,
  ): AsyncIterable<MailChangePage> {
    const folders = request.folders;
    const nextFolders = graphFolderCursors(request.cursor);
    for (const [folderIndex, folderId] of folders.entries()) {
      const cursor = graphFolderCursor(request.cursor, folderId);
      let url =
        cursor?.deltaLink ??
        cursor?.nextLink ??
        initialDeltaUrl(this.#baseUrl, folderId, request.lookbackDays, request.pageSize);
      do {
        let page: GraphPage<GraphMessage>;
        try {
          page = await this.#client.get<GraphPage<GraphMessage>>(url, context);
        } catch (error) {
          if (error instanceof MailConnectorError && error.category === 'parse_changed') {
            throw new MailConnectorError(
              'cursor_invalid',
              'Microsoft Graph delta cursor is no longer valid.',
              { cause: error },
            );
          }
          throw error;
        }
        const refs = (page.value ?? []).map((item) => this.#ref(context, item));
        const folderCursor = page['@odata.deltaLink']
          ? { deltaLink: page['@odata.deltaLink'] }
          : page['@odata.nextLink']
            ? { nextLink: page['@odata.nextLink'] }
            : {};
        nextFolders[folderId] = folderCursor;
        yield {
          messages: refs,
          nextCursor: { folders: { ...nextFolders } },
          hasMore: Boolean(page['@odata.nextLink']) || folderIndex < folders.length - 1,
        };
        url = page['@odata.nextLink'] ?? '';
      } while (url);
    }
  }

  public async fetchMessage(
    context: MailboxReadContext,
    message: ExternalMailMessageRef,
  ): Promise<ExternalMailMessage> {
    const result = await this.#client.get<GraphMessage>(
      `${this.#baseUrl}/messages/${encodeURIComponent(message.externalMessageKey)}?$select=id,changeKey,receivedDateTime,subject,webLink,parentFolderId,conversationId,from,body`,
      context,
    );
    const from = result.from?.emailAddress;
    const isHtml = result.body?.contentType?.toLowerCase() === 'html';
    const body = result.body?.content ?? '';
    return externalMailMessageSchema.parse(
      safeMessage({
        ...message,
        subject: result.subject ?? '',
        fromName: from?.name ?? '',
        fromAddress: from?.address ?? '',
        textBody: isHtml ? '' : body,
        htmlBody: isHtml ? body : null,
        // Graph 已提供结构化发件人和主题，无需请求可能超长的反垃圾邮件头。
        headers: {},
      }),
    );
  }

  public async healthCheck(context: MailboxReadContext): Promise<MailHealthResult> {
    await this.listFolders(context);
    return { status: 'healthy', checkedAt: Date.now() };
  }

  #ref(context: MailboxReadContext, item: GraphMessage): ExternalMailMessageRef {
    const key = item.immutableId ?? item.id;
    const receivedAt = Date.parse(item.receivedDateTime ?? '') || Date.now();
    return safeRef(
      externalMailMessageRefSchema.parse({
        mailboxKey: context.mailboxKey,
        providerKey: 'microsoft-graph',
        externalMessageKey: key,
        folderId: item.parentFolderId ?? 'inbox',
        threadKey: item.conversationId ?? null,
        receivedAt,
        contentVersion: item.changeKey ?? key,
        sourceUrl: item.webLink ?? null,
        changeKind: item.id ? 'added' : 'removed',
      }),
    );
  }
}

/** Graph 初始 delta 使用接收时间过滤，避免为建立游标而遍历完整邮箱历史。 */
function initialDeltaUrl(
  baseUrl: string,
  folderId: string,
  lookbackDays: number,
  pageSize: number | undefined,
): string {
  const url = new URL(`${baseUrl}/mailFolders/${encodeURIComponent(folderId)}/messages/delta`);
  const boundedDays = Math.min(Math.max(lookbackDays, 1), 365);
  const receivedAfter = new Date(Date.now() - boundedDays * 86_400_000).toISOString();
  url.searchParams.set(
    '$select',
    'id,changeKey,receivedDateTime,subject,conversationId,parentFolderId,webLink,from',
  );
  url.searchParams.set('$top', String(Math.min(pageSize ?? 100, 500)));
  url.searchParams.set('$filter', `receivedDateTime ge ${receivedAfter}`);
  return url.toString();
}

function graphFolderCursors(
  value: unknown,
): Record<string, { deltaLink?: string; nextLink?: string }> {
  if (!value || typeof value !== 'object') return {};
  const folders = (value as Record<string, unknown>).folders;
  if (!folders || typeof folders !== 'object') return {};
  const result: Record<string, { deltaLink?: string; nextLink?: string }> = {};
  for (const [folderId, raw] of Object.entries(folders as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue;
    const deltaLink = (raw as Record<string, unknown>).deltaLink;
    const nextLink = (raw as Record<string, unknown>).nextLink;
    result[folderId] = {
      ...(typeof deltaLink === 'string' ? { deltaLink } : {}),
      ...(typeof nextLink === 'string' ? { nextLink } : {}),
    };
  }
  return result;
}

function graphFolderCursor(
  value: unknown,
  folderId: string,
): { deltaLink?: string; nextLink?: string } | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (record.folderId === folderId) {
    const flatDeltaLink = record.deltaLink;
    const flatNextLink = record.nextLink;
    return typeof flatDeltaLink === 'string' || typeof flatNextLink === 'string'
      ? {
          ...(typeof flatDeltaLink === 'string' ? { deltaLink: flatDeltaLink } : {}),
          ...(typeof flatNextLink === 'string' ? { nextLink: flatNextLink } : {}),
        }
      : null;
  }
  const folders = record.folders;
  if (!folders || typeof folders !== 'object') return null;
  const cursor = (folders as Record<string, unknown>)[folderId];
  if (!cursor || typeof cursor !== 'object') return null;
  const deltaLink = (cursor as Record<string, unknown>).deltaLink;
  const nextLink = (cursor as Record<string, unknown>).nextLink;
  return typeof deltaLink === 'string' || typeof nextLink === 'string'
    ? {
        ...(typeof deltaLink === 'string' ? { deltaLink } : {}),
        ...(typeof nextLink === 'string' ? { nextLink } : {}),
      }
    : null;
}
