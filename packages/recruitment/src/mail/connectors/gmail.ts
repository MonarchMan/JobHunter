import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  MailConnectorError,
  externalMailMessageRefSchema,
  externalMailMessageSchema,
  type MailChangePage,
  type MailboxConnector,
  type MailboxReadContext,
  type MailChangeRequest,
  type MailFolder,
  type ExternalMailMessage,
  type ExternalMailMessageRef,
  type MailHealthResult,
} from '@jobhunter/recruitment/mail-contracts';
import { safeMessage, safeRef } from './shared.js';
import { OAuthMailClient, type OAuthCredentialVault } from './oauth-mail-client.js';
import type { OAuthClientConfig } from './oauth.js';
import { gmailConnectorMetadata } from './metadata.js';

/** 目录仅使用稳定标识和显示信息，不从标签名称拼接 Gmail 查询语句。 */
const labelListSchema = z.object({
  labels: z.array(
    z.object({
      id: z.string().min(1).max(512),
      name: z.string().min(1),
      type: z
        .string()
        .toLowerCase()
        .pipe(z.enum(['system', 'user']))
        .optional(),
    }),
  ),
});
const excludedLabels = new Set(['SPAM', 'TRASH']);

/** historyId 覆盖整个邮箱，只有已经回溯的标签才能从该位置开始续读。 */
const gmailCursorSchema = z.object({
  historyId: z.string().min(1),
  pageToken: z.string().optional(),
  labelIds: z.array(z.string().min(1)),
});

/** 同时命中多个标签时优先使用已选顺序，垃圾与已删除标记始终优先排除。 */
function selectedLabel(
  current: readonly string[],
  selected: readonly string[],
): string | undefined {
  if (current.some((label) => excludedLabels.has(label))) return undefined;
  return selected.find((label) => current.includes(label));
}

interface GmailMessageListResponse {
  messages?: { id: string; threadId?: string }[];
  nextPageToken?: string;
  resultSizeEstimate?: number;
}
interface GmailHistoryResponse {
  history?: {
    id: string;
    messagesAdded?: { message: GmailApiMessage }[];
    labelsAdded?: { message: GmailApiMessage; labelIds: string[] }[];
    messages?: GmailApiMessage[];
    messagesDeleted?: { message: GmailApiMessage }[];
  }[];
  nextPageToken?: string;
  historyId?: string;
}
interface GmailApiMessage {
  id: string;
  threadId?: string;
  internalDate?: string;
  labelIds?: string[];
  payload?: GmailPayload;
  snippet?: string;
}
interface GmailPayload {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string };
  parts?: GmailPayload[];
}

/** Gmail API 的只读连接器；游标是 Gmail historyId，网络请求始终在事务外执行。 */
export class GmailConnector implements MailboxConnector {
  public readonly metadata = gmailConnectorMetadata;
  readonly #client: OAuthMailClient;
  readonly #baseUrl = 'https://gmail.googleapis.com/gmail/v1/users/me';

  public constructor(vault: OAuthCredentialVault, config?: OAuthClientConfig | null) {
    this.#client = new OAuthMailClient(this.metadata.providerKey, vault, config);
  }

  /** 只读列出可同步的标签，排除系统垃圾邮件和回收站。 */
  public async listFolders(context: MailboxReadContext): Promise<readonly MailFolder[]> {
    const result = labelListSchema.safeParse(
      await this.#client.get<unknown>(`${this.#baseUrl}/labels`, context),
    );
    if (!result.success) throw new MailConnectorError('parse_changed', 'Invalid Gmail label list.');
    return result.data.labels
      .filter((label) => !excludedLabels.has(label.id))
      .map((label) => ({
        id: label.id,
        displayName: label.name,
        kind: label.id === 'INBOX' ? 'inbox' : (label.type ?? 'user'),
        selectable: true,
      }));
  }

  /** 按选定标签的并集回溯，随后以同一范围追踪新增邮件和后来打上的标签。 */
  public async *discoverChanges(
    context: MailboxReadContext,
    request: MailChangeRequest,
  ): AsyncIterable<MailChangePage> {
    const pageSize = Math.min(request.pageSize ?? 100, 500);
    const labelIds = [...new Set(request.folders.map((id) => id.replace(/^label:/, '')))].filter(
      (id) => id && !excludedLabels.has(id),
    );
    if (!labelIds.length)
      throw new MailConnectorError('invalid_config', 'Missing selectable Gmail label.');
    // 1、缩小或重排范围可续读。新增标签或无法证明旧范围时按窗口补扫。
    const cursor = gmailCursorSchema.safeParse(request.cursor).data;
    const seen = new Set<string>();
    if (cursor && labelIds.every((id) => cursor.labelIds.includes(id))) {
      yield* this.#historyPages(
        context,
        labelIds,
        cursor.historyId,
        pageSize,
        seen,
        cursor.pageToken,
      );
      return;
    }
    // 2、先取得增量起点，以免在回溯期间漏掉新增邮件。
    const initialProfile = await this.#client.get<{ historyId: string }>(
      `${this.#baseUrl}/profile`,
      context,
    );
    const after = Math.floor(
      (Date.now() - Math.min(request.lookbackDays, 365) * 86_400_000) / 1000,
    );
    // 3、同一次请求传多个 labelIds 会取交集，须分别分页并按消息 ID 去重。
    for (const labelId of labelIds) {
      let pageToken: string | undefined;
      do {
        const url = new URL(`${this.#baseUrl}/messages`);
        url.searchParams.set('maxResults', String(pageSize));
        url.searchParams.set('q', `after:${String(after)}`);
        url.searchParams.set('labelIds', labelId);
        url.searchParams.set('includeSpamTrash', 'false');
        if (pageToken) url.searchParams.set('pageToken', pageToken);
        const list = await this.#client.get<GmailMessageListResponse>(url, context);
        const ids = (list.messages ?? []).map((item) => item.id);
        const messages = await this.#refs(context, ids, labelIds, seen);
        if (messages.length) {
          // 3.a、回溯页不能共用空游标，否则任务检查点会将第二页误判为已提交。
          const scanPage = createHash('sha256')
            .update(JSON.stringify(messages.map((item) => item.externalMessageKey)))
            .digest('hex');
          yield { messages, nextCursor: { scanPage }, hasMore: true };
        }
        pageToken = list.nextPageToken;
      } while (pageToken);
    }
    yield* this.#historyPages(context, labelIds, initialProfile.historyId, pageSize, seen);
  }

  public async fetchMessage(
    context: MailboxReadContext,
    message: ExternalMailMessageRef,
  ): Promise<ExternalMailMessage> {
    const result = await this.#client.get<GmailApiMessage>(
      `${this.#baseUrl}/messages/${encodeURIComponent(message.externalMessageKey)}?format=full`,
      context,
    );
    return externalMailMessageSchema.parse(
      safeMessage({
        ...message,
        subject: header(result.payload, 'subject'),
        fromName: header(result.payload, 'from'),
        fromAddress: parseAddress(header(result.payload, 'from')),
        textBody: decodeBody(result.payload, 'text/plain'),
        htmlBody: nullableBody(result.payload, 'text/html'),
        // 只提取分类所需字段，避免无关的超长邮件头阻断正文读取。
        headers: {},
      }),
    );
  }

  public async healthCheck(context: MailboxReadContext): Promise<MailHealthResult> {
    await this.listFolders(context);
    return { status: 'healthy', checkedAt: Date.now() };
  }

  /** 增量记录可能只有消息 ID，最终以当前元数据核验范围。 */
  async *#historyPages(
    context: MailboxReadContext,
    labelIds: readonly string[],
    historyId: string,
    pageSize: number,
    seen: Set<string>,
    initialPageToken?: string,
  ): AsyncIterable<MailChangePage> {
    let pageToken: string | undefined = initialPageToken;
    do {
      const url = new URL(`${this.#baseUrl}/history`);
      url.searchParams.set('startHistoryId', historyId);
      url.searchParams.append('historyTypes', 'messageAdded');
      url.searchParams.append('historyTypes', 'labelAdded');
      url.searchParams.set('maxResults', String(pageSize));
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      let result: GmailHistoryResponse;
      try {
        result = await this.#client.get<GmailHistoryResponse>(url, context);
      } catch (error) {
        if (error instanceof MailConnectorError && error.category === 'parse_changed') {
          throw new MailConnectorError(
            'cursor_invalid',
            'Gmail history cursor is no longer valid.',
            { cause: error },
          );
        }
        throw error;
      }
      const ids = new Set<string>();
      for (const entry of result.history ?? []) {
        const additions =
          entry.messagesAdded?.map((item) => item.message) ??
          (entry.labelsAdded ? [] : (entry.messages ?? []));
        for (const message of additions) {
          if (!message.labelIds || selectedLabel(message.labelIds, labelIds)) ids.add(message.id);
        }
        for (const item of entry.labelsAdded ?? []) {
          if (item.labelIds.some((label) => labelIds.includes(label))) ids.add(item.message.id);
        }
      }
      pageToken = result.nextPageToken;
      yield {
        messages: await this.#refs(context, ids, labelIds, seen),
        nextCursor: pageToken
          ? { historyId, pageToken, labelIds }
          : { historyId: result.historyId ?? historyId, labelIds },
        hasMore: Boolean(pageToken),
      };
    } while (pageToken);
  }

  /** 同一邮件可同时出现于多个标签、多个历史事件以及回溯与增量的交界处。 */
  async #refs(
    context: MailboxReadContext,
    ids: Iterable<string>,
    labelIds: readonly string[],
    seen: Set<string>,
  ): Promise<ExternalMailMessageRef[]> {
    const refs: ExternalMailMessageRef[] = [];
    for (const id of ids) {
      if (seen.has(id)) continue;
      try {
        const ref = await this.#ref(context, id, labelIds);
        if (!ref) continue;
        seen.add(id);
        refs.push(ref);
      } catch (error) {
        // 邮件可能在增量记录创建后已被永久删除，不能让它阻塞同页其他邮件。
        if (!(error instanceof MailConnectorError && error.category === 'message_not_found'))
          throw error;
      }
    }
    return refs;
  }

  /** 即使在列表与元数据请求之间发生移动，也不得读取已移出范围的邮件正文。 */
  async #ref(
    context: MailboxReadContext,
    id: string,
    labelIds: readonly string[],
  ): Promise<ExternalMailMessageRef | null> {
    const result = await this.#client.get<GmailApiMessage>(
      `${this.#baseUrl}/messages/${encodeURIComponent(id)}?format=metadata&fields=id,threadId,labelIds,internalDate`,
      context,
    );
    const folderId = selectedLabel(result.labelIds ?? [], labelIds);
    if (!folderId) return null;
    const receivedAt = Number(result.internalDate ?? Date.now());
    return safeRef(
      externalMailMessageRefSchema.parse({
        mailboxKey: context.mailboxKey,
        providerKey: 'gmail',
        externalMessageKey: result.id,
        folderId,
        threadKey: result.threadId ?? null,
        receivedAt: Number.isFinite(receivedAt) ? receivedAt : Date.now(),
        contentVersion: result.internalDate ?? result.id,
        sourceUrl: null,
        changeKind: 'added',
      }),
    );
  }
}

function header(payload: GmailPayload | undefined, name: string): string {
  return (
    payload?.headers?.find((item) => item.name.toLowerCase() === name.toLowerCase())?.value ?? ''
  );
}
function parseAddress(value: string): string {
  const match = /<([^>]+)>/u.exec(value);
  return match?.[1] ?? value;
}
function decodeBody(payload: GmailPayload | undefined, mimeType: string): string {
  if (!payload) return '';
  const disposition = header(payload, 'content-disposition').toLocaleLowerCase();
  if (
    payload.filename ||
    disposition.includes('attachment') ||
    payload.mimeType?.startsWith('message/')
  )
    return '';
  if (payload.mimeType === mimeType && payload.body?.data) {
    return Buffer.from(payload.body.data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString(
      'utf8',
    );
  }
  for (const part of payload.parts ?? []) {
    const value = decodeBody(part, mimeType);
    if (value) return value;
  }
  return '';
}
function nullableBody(payload: GmailPayload | undefined, mimeType: string): string | null {
  const value = decodeBody(payload, mimeType);
  return value || null;
}
