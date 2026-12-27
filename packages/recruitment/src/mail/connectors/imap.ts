import type { ImapFlow, FetchMessageObject, ListResponse, MessageStructureObject } from 'imapflow';
import { createHash } from 'node:crypto';
import { z } from 'zod';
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
import { credentialValue, safeMessage, safeRef } from './shared.js';
import { imapConnectorMetadata } from './metadata.js';

interface ImapCursor {
  /** Zod 对可选字段可能显式返回 undefined，因此边界类型需要接受该形态。 */
  folders?:
    | Record<string, { uidValidity: string; lastUid: number; highestModSeq?: string | undefined }>
    | undefined;
}

const imapCursorSchema = z.object({
  folders: z
    .record(
      z.string(),
      z.object({
        uidValidity: z.string(),
        lastUid: z.number().int().nonnegative(),
        highestModSeq: z.string().optional(),
      }),
    )
    .optional(),
});
interface ImapCredentials {
  host?: string;
  port?: string;
  user?: string;
  password?: string;
  tls?: string;
}

/** 目录读取只依赖标识和标记，缺少展示名或订阅状态时按路径判断。 */
type ImapFolder = Pick<ListResponse, 'path' | 'flags' | 'specialUse'> &
  Partial<Pick<ListResponse, 'name' | 'listed'>>;

/** 目录选择与移信恢复共用读取边界，避免访问占位目录、垃圾邮件和已删除邮件。 */
function isReadableFolder({
  path,
  name = path,
  listed = true,
  flags,
  specialUse,
}: ImapFolder): boolean {
  // 1、仅订阅记录可能在目录删除后残留，服务端标记的不可选项也不能打开。
  if (!path.trim() || !listed) return false;
  const excluded = /^\\(?:Noselect|NonExistent|Junk|Spam|Trash)$/iu;
  if (excluded.test(specialUse ?? '') || [...flags].some((flag) => excluded.test(flag)))
    return false;
  // 2、部分服务未标记特殊用途，只匹配完整目录名，避免误排名称中包含关键词的自建目录。
  return !/^(?:junk(?: (?:e-?)?mail)?|spam|trash|deleted(?: items| messages)?|垃圾邮件|垃圾箱|已删除(?:邮件)?|废纸篓)$/iu.test(
    name,
  );
}

/** 通用 IMAP over TLS 连接器；所有邮箱操作使用 EXAMINE 和 BODY.PEEK，避免修改已读状态。 */
export class ImapConnector implements MailboxConnector {
  public readonly metadata = imapConnectorMetadata;
  readonly #credentials: (
    ref: string,
    signal?: AbortSignal,
  ) => Promise<Readonly<Record<string, string>>>;

  public constructor(
    credentials: (ref: string, signal?: AbortSignal) => Promise<Readonly<Record<string, string>>>,
  ) {
    this.#credentials = credentials;
  }

  /** 只读取目录元数据，取消或超时时主动断开连接，避免设置页等待 IMAP 长连接。 */
  public async listFolders(context: MailboxReadContext): Promise<readonly MailFolder[]> {
    const client = await this.#createClient(context);
    const close = (): void => {
      client.close();
    };
    const timer = setTimeout(close, context.timeoutMs ?? 30_000);
    context.signal?.addEventListener('abort', close, { once: true });
    client.on('error', close);
    try {
      context.signal?.throwIfAborted();
      await client.connect();
      const boxes = await client.list();
      // 1、仅 INBOX 不区分大小写，其他目录保留完整路径以区分不同父目录下的同名项。
      return boxes.filter(isReadableFolder).map((box) => {
        const inbox = box.path.toUpperCase() === 'INBOX' || box.specialUse === '\\Inbox';
        return {
          id: inbox ? 'INBOX' : box.path,
          displayName: inbox ? '收件箱' : box.path,
          kind: inbox ? 'inbox' : 'user',
          selectable: true,
        };
      });
    } catch (error) {
      throw new MailConnectorError(
        context.signal?.aborted ? 'cancelled' : 'network_temporary',
        'Unable to list IMAP folders.',
        { cause: error },
      );
    } finally {
      // 2、退出也受同一时限约束，迟到的取消信号不能再触碰已释放的客户端。
      await client.logout().catch(close);
      clearTimeout(timer);
      context.signal?.removeEventListener('abort', close);
    }
  }

  public async *discoverChanges(
    context: MailboxReadContext,
    request: MailChangeRequest,
  ): AsyncIterable<MailChangePage> {
    const credentials = await this.#credentials(context.credentialRef, context.signal);
    const client = await this.#connect(context, credentials);
    try {
      const cursor = asImapCursor(request.cursor);
      const folders = request.folders;
      const nextFolders = { ...(cursor?.folders ?? {}) };
      for (const [folderIndex, folder] of folders.entries()) {
        const mailbox = await client.mailboxOpen(folder, { readOnly: true });
        const uidValidity = String(mailbox.uidValidity);
        const state = cursor?.folders?.[folder];
        if (state && state.uidValidity !== uidValidity)
          throw new MailConnectorError('cursor_invalid', 'IMAP UIDVALIDITY changed.');
        const lastUid = state?.lastUid ?? 0;
        const start = Math.max(lastUid + 1, 1);
        const refs: ExternalMailMessageRef[] = [];
        const boundedDays = Math.min(Math.max(request.lookbackDays, 1), 365);
        const receivedAfter = Date.now() - boundedDays * 86_400_000;
        // 1、已有游标时只读新增 UID；2、首次或重建时由服务器按日期搜索，禁止从 UID 1 扫完整邮箱。
        let range: string | number[];
        if (state) {
          range = start < mailbox.uidNext ? `${String(start)}:*` : [];
        } else {
          const initialUids = await client.search(
            { since: new Date(receivedAfter) },
            { uid: true },
          );
          range = initialUids === false ? [] : initialUids;
        }
        if (mailbox.exists > 0 && (typeof range === 'string' || range.length > 0)) {
          for await (const item of client.fetch(
            range,
            { uid: true, envelope: true, internalDate: true, flags: true },
            { uid: true },
          ))
            if (state || new Date(item.internalDate ?? Date.now()).valueOf() >= receivedAfter) {
              refs.push(this.#ref(context, folder, uidValidity, item));
            }
        }
        const discoveredLastUid = refs.at(-1)?.externalMessageKey.split(':').at(-1);
        nextFolders[folder] = {
          uidValidity,
          // 初始扫描完成后直接锚定打开邮箱时的末尾，下一轮只读取此后到达的 UID。
          lastUid: state
            ? discoveredLastUid
              ? Number(discoveredLastUid)
              : lastUid
            : Math.max(mailbox.uidNext - 1, 0),
          ...(mailbox.highestModseq ? { highestModSeq: String(mailbox.highestModseq) } : {}),
        };
        yield {
          messages: refs,
          nextCursor: { folders: { ...nextFolders } },
          hasMore: folderIndex < folders.length - 1,
        };
      }
    } finally {
      await client.logout().catch(() => undefined);
    }
  }

  public async fetchMessage(
    context: MailboxReadContext,
    message: ExternalMailMessageRef,
  ): Promise<ExternalMailMessage> {
    const credentials = await this.#credentials(context.credentialRef, context.signal);
    const client = await this.#connect(context, credentials);
    try {
      const mailbox = await client.mailboxOpen(message.folderId, { readOnly: true });
      const keySegments = message.externalMessageKey.split(':');
      const uid = Number(keySegments.at(-1));
      const expectedUidValidity = keySegments.at(-2);
      if (
        !Number.isSafeInteger(uid) ||
        uid < 1 ||
        expectedUidValidity !== String(mailbox.uidValidity)
      ) {
        throw new MailConnectorError('cursor_invalid', 'IMAP message identity is no longer valid.');
      }
      // 1、先读取信封和 BODYSTRUCTURE；2、只选择非附件的 text/plain 或 text/html 部件。
      let metadata = await client.fetchOne(
        String(uid),
        { uid: true, envelope: true, bodyStructure: true },
        { uid: true },
      );
      // 1.a、移走邮件会更换 UID；只有可验证的 Message-ID 哈希才能恢复读取。
      let bodyUid = uid;
      let recovered = false;
      if (!metadata && context.messageIdHash) {
        metadata = await this.#findMovedMessage(client, context, message, context.messageIdHash);
        if (metadata) {
          bodyUid = metadata.uid;
          recovered = true;
        }
      }
      if (!metadata)
        throw new MailConnectorError('message_not_found', 'IMAP message was not found.');
      if (!metadata.bodyStructure)
        throw new MailConnectorError('parse_changed', 'IMAP message body structure is missing.');
      const parts = selectBodyParts(metadata.bodyStructure);
      const result =
        parts.length === 0
          ? metadata
          : await client.fetchOne(
              String(bodyUid),
              {
                uid: true,
                bodyParts: parts.map((part) => ({
                  key: part.part,
                  maxLength: part.type === 'text/plain' ? 200_000 : 400_000,
                })),
              },
              { uid: true },
            );
      if (!result) throw new MailConnectorError('message_not_found', 'IMAP message was not found.');
      const parsedBodies = await parseSelectedBodies(parts, result.bodyParts ?? new Map());
      if (recovered && !parsedBodies.text.trim() && !parsedBodies.html?.trim())
        throw new MailConnectorError(
          'message_not_found',
          'Moved IMAP message has no readable body.',
        );
      const from = metadata.envelope?.from?.[0];
      return externalMailMessageSchema.parse(
        safeMessage({
          ...message,
          subject: metadata.envelope?.subject ?? '',
          fromName: from?.name ?? '',
          fromAddress: from?.address ?? '',
          textBody: parsedBodies.text,
          htmlBody: parsedBodies.html,
          headers: {},
        }),
      );
    } finally {
      await client.logout().catch(() => undefined);
    }
  }

  /** 查询原接收日前后三天内的信封，只按精确哈希匹配，不读取其他邮件正文。 */
  async #findMovedMessage(
    client: ImapFlow,
    context: MailboxReadContext,
    message: ExternalMailMessageRef,
    messageIdHash: string,
  ): Promise<FetchMessageObject | false> {
    const dayMs = 86_400_000;
    const sentSince = new Date(message.receivedAt - 3 * dayMs);
    const sentBefore = new Date(message.receivedAt + 4 * dayMs);
    for (const folder of await client.list()) {
      context.signal?.throwIfAborted();
      if (folder.path === message.folderId || !isReadableFolder(folder)) continue;
      await client.mailboxOpen(folder.path, { readOnly: true });
      const candidates = await client.search({ sentSince, sentBefore }, { uid: true });
      if (!candidates || candidates.length === 0 || candidates.length > 2000) continue;
      // fetchAll 结束后才能发起下一条 IMAP 命令。
      const envelopes = await client.fetchAll(
        candidates,
        { uid: true, envelope: true },
        { uid: true },
      );
      for (const candidate of envelopes) {
        const messageId = candidate.envelope?.messageId;
        if (!messageId || createHash('sha256').update(messageId).digest('hex') !== messageIdHash)
          continue;
        const metadata = await client.fetchOne(
          String(candidate.uid),
          { uid: true, envelope: true, bodyStructure: true },
          { uid: true },
        );
        if (metadata && metadata.uid === candidate.uid && metadata.bodyStructure) return metadata;
      }
    }
    return false;
  }

  public async healthCheck(context: MailboxReadContext): Promise<MailHealthResult> {
    const client = await this.#connect(context);
    await client.logout();
    return { status: 'healthy', checkedAt: Date.now() };
  }

  /** 从凭据引用创建独立客户端，调用方负责连接和释放。 */
  async #createClient(
    context: MailboxReadContext,
    provided?: Readonly<Record<string, string>>,
  ): Promise<ImapFlow> {
    const values = (provided ??
      (await credentialValue(context, this.#credentials))) as ImapCredentials;
    if (!values.host || !values.user || !values.password)
      throw new MailConnectorError('invalid_config', 'IMAP host, user and password are required.');
    // 连接器注册与配置校验都不需要加载 IMAP 协议实现。
    const { ImapFlow } = await import('imapflow');
    return new ImapFlow({
      host: values.host,
      port: Number(values.port ?? 993),
      secure: values.tls !== 'starttls',
      auth: { user: values.user, pass: values.password },
      logger: false,
    });
  }

  /** 建立同步、正文读取和健康检查所需的 IMAP 连接。 */
  async #connect(
    context: MailboxReadContext,
    provided?: Readonly<Record<string, string>>,
  ): Promise<ImapFlow> {
    const client = await this.#createClient(context, provided);
    try {
      await client.connect();
      return client;
    } catch (error) {
      throw new MailConnectorError('network_temporary', 'Unable to connect to IMAP over TLS.', {
        cause: error,
      });
    }
  }

  #ref(
    context: MailboxReadContext,
    folder: string,
    uidValidity: string,
    item: FetchMessageObject,
  ): ExternalMailMessageRef {
    const receivedAt = item.internalDate?.valueOf() ?? Date.now();
    return safeRef(
      externalMailMessageRefSchema.parse({
        mailboxKey: context.mailboxKey,
        providerKey: 'imap',
        externalMessageKey: `${folder}:${uidValidity}:${String(item.uid)}`,
        folderId: folder,
        threadKey: item.envelope?.messageId ?? null,
        receivedAt,
        contentVersion: `${uidValidity}:${String(item.uid)}`,
        sourceUrl: null,
        changeKind: 'added',
      }),
    );
  }
}

interface SelectedBodyPart {
  readonly part: string;
  readonly type: 'text/plain' | 'text/html';
  readonly charset: string | null;
  readonly encoding: string | null;
}

/** 遍历 BODYSTRUCTURE，只保留正文文本，明确排除附件、日历和嵌套邮件。 */
function selectBodyParts(root: MessageStructureObject): readonly SelectedBodyPart[] {
  const selected: SelectedBodyPart[] = [];
  const visit = (node: MessageStructureObject, isRoot = false): void => {
    // 1、先排除整棵附件/嵌套邮件子树，避免误把附件中的 text/plain 当成当前正文。
    const type = node.type.toLocaleLowerCase();
    const filename = node.dispositionParameters?.filename ?? node.parameters?.name;
    if (
      type === 'message/rfc822' ||
      node.disposition?.toLocaleLowerCase() === 'attachment' ||
      filename
    )
      return;
    // 2、只遍历正文容器；容器本身没有部件编号时仍需处理其非附件子部件。
    for (const child of node.childNodes ?? []) visit(child);
    const part = node.part ?? (isRoot ? '1' : null);
    if (!part || (type !== 'text/plain' && type !== 'text/html')) {
      return;
    }
    selected.push({
      part,
      type,
      charset: node.parameters?.charset ?? null,
      encoding: node.encoding ?? null,
    });
  };
  visit(root, true);
  return selected;
}

/** 使用 MIME 解码器处理选中的正文部件，不把完整邮件或附件交给解析器。 */
async function parseSelectedBodies(
  parts: readonly SelectedBodyPart[],
  values: ReadonlyMap<string, Buffer>,
): Promise<{ readonly text: string; readonly html: string | null }> {
  const { simpleParser } = await import('mailparser');
  let text = '';
  let html: string | null = null;
  for (const part of parts) {
    const value = values.get(part.part);
    if (!value) continue;
    const headers = [
      `Content-Type: ${part.type}${part.charset ? `; charset=${JSON.stringify(part.charset)}` : ''}`,
      ...(part.encoding ? [`Content-Transfer-Encoding: ${part.encoding}`] : []),
      '',
      '',
    ].join('\r\n');
    const parsed = await simpleParser(Buffer.concat([Buffer.from(headers, 'ascii'), value]));
    if (part.type === 'text/plain' && !text) text = parsed.text ?? '';
    if (part.type === 'text/html' && html === null) {
      html = typeof parsed.html === 'string' ? parsed.html : null;
    }
  }
  return { text, html };
}

function asImapCursor(value: unknown): ImapCursor | null {
  const parsed = imapCursorSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
