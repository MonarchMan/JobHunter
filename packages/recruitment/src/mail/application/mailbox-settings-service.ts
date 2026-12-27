import {
  mailboxConfigSchema,
  mailboxFolderLimit,
  mailFolderSchema,
  type MailConnectorMetadata,
  type MailFolder,
  type MailboxConfig,
  type MailboxReadContext,
  type MailboxRuntimeState,
  type WritableCredentialVault,
} from '@jobhunter/recruitment/mail-contracts';
import { z } from 'zod';
import { defaultSyncWeekday } from '../../contracts/sync-schedule.js';

const mailboxAddressSchema = z.email().max(320);
// IMAP 路径可能含逗号或首尾空格，校验非空后须原样保留供应商标识。
const folderIdSchema = z.string().max(512).regex(/\S/);
const folderSelectionSchema = z
  .array(folderIdSchema)
  .min(1)
  .max(mailboxFolderLimit)
  .refine((ids) => new Set(ids).size === ids.length);

/** 由装配层选择已注册的连接器，设置用例不依赖具体邮箱协议。 */
type ReadFolders = (
  provider: MailboxConfig['providerKey'],
  context: MailboxReadContext,
) => Promise<readonly MailFolder[]>;

/** 只将目录标识和显示名称交给设置页。 */
export type MailboxFolderOption = Pick<MailFolder, 'id' | 'displayName'>;

/** 设置页提交的 IMAP/QQ 连接参数；password 只在本次请求中存在。 */
export const imapMailboxCreateSchema = z
  .object({
    preset: z.enum(['qq', 'custom']),
    address: mailboxAddressSchema,
    password: z.string().min(1).max(1024),
    host: z
      .string()
      .trim()
      .max(253)
      .regex(/^[A-Za-z0-9.-]+$/)
      .optional(),
    port: z.coerce.number().int().min(1).max(65_535).default(993),
    tls: z.enum(['ssl', 'starttls']).default('ssl'),
    folders: folderSelectionSchema.default(['INBOX']),
    initialLookbackDays: z.number().int().min(1).max(365).default(30),
  })
  .superRefine((input, context) => {
    if (input.preset === 'custom' && !input.host) {
      context.addIssue({
        code: 'custom',
        path: ['host'],
        message: 'Custom IMAP host is required.',
      });
    }
  });
export type ImapMailboxCreateInput = z.infer<typeof imapMailboxCreateSchema>;

/** OAuth 回调完成后提交的邮箱身份和短生命周期令牌；令牌只会写入加密凭据文件。 */
export const oauthMailboxCreateSchema = z
  .object({
    providerKey: z.enum(['gmail', 'microsoft-graph']),
    address: mailboxAddressSchema,
    accessToken: z.string().min(1).max(16_384),
    refreshToken: z.string().max(16_384).nullable(),
    expiresAt: z.number().int().nonnegative().nullable(),
    scope: z.string().max(4096),
    tokenType: z.string().min(1).max(128),
    folders: folderSelectionSchema,
    initialLookbackDays: z.number().int().min(1).max(365).default(30),
  })
  .strict();
export type OAuthMailboxCreateInput = z.infer<typeof oauthMailboxCreateSchema>;

/** 设置页允许修改的邮箱字段；newPassword 只用于覆盖凭据库中的旧授权码。 */
export const mailboxSettingsUpdateSchema = z
  .object({
    enabled: z.boolean().optional(),
    folders: folderSelectionSchema.optional(),
    initialLookbackDays: z.number().int().min(1).max(365).optional(),
    syncFrequency: mailboxConfigSchema.shape.syncFrequency,
    syncWeekday: mailboxConfigSchema.shape.syncWeekday,
    syncTime: mailboxConfigSchema.shape.syncTime,
    newPassword: z.string().min(1).max(1024).optional(),
  })
  .strict();
export type MailboxSettingsUpdate = z.infer<typeof mailboxSettingsUpdateSchema>;

/** 邮箱配置存储端口；实现可以是本地 JSON 文件或未来的其他本地存储。 */
export interface MailboxConfigStorePort {
  list(): Promise<readonly MailboxConfig[]>;
  upsert(config: MailboxConfig): Promise<void>;
  remove(mailboxKey: string): Promise<void>;
  readonly filePath?: string;
}

/** 游标状态的最小读取端口，避免设置页依赖连接器实现。 */
export interface MailboxRuntimeStatePort {
  read(mailboxKey: string): Promise<MailboxRuntimeState | null>;
  remove?(mailboxKey: string): Promise<void>;
}

/** 仅供本地设置页展示，完整地址不写回邮箱配置或任务。 */
export interface MailboxSettingsView {
  readonly mailboxKey: string;
  readonly providerKey: MailboxConfig['providerKey'];
  readonly maskedAddress: string;
  readonly displayAddress: string;
  readonly folders: readonly string[];
  readonly initialLookbackDays: number;
  readonly syncFrequency: 'daily' | 'weekly';
  readonly syncWeekday: number;
  readonly syncTime: string;
  readonly enabled: boolean;
  readonly supportStatus: MailConnectorMetadata['supportStatus'];
  readonly syncStatus: 'not_synced' | 'ready' | 'auth_required' | 'failed';
  readonly lastSuccessAt: number | null;
  readonly lastFailureAt: number | null;
  readonly lastErrorCategory: string | null;
}

/** Web 邮箱配置及运行状态总览。 */
export interface MailboxSettingsSnapshot {
  readonly configurationPath: string | null;
  readonly mailboxes: readonly MailboxSettingsView[];
}

/** 统一的邮箱设置错误，HTTP 层只需映射固定错误码。 */
export class MailboxSettingsError extends Error {
  public constructor(
    public readonly code:
      'not_found' | 'invalid' | 'credential_unavailable' | 'folders_unavailable',
    message: string,
  ) {
    super(message);
    this.name = 'MailboxSettingsError';
  }
}

/** 管理邮箱非敏感配置和加密凭据引用，不执行实际邮件网络同步。 */
export class MailboxSettingsService {
  readonly #configs: MailboxConfigStorePort;
  readonly #credentials: WritableCredentialVault;
  readonly #runtimeState: MailboxRuntimeStatePort;
  readonly #metadata: ReadonlyMap<MailboxConfig['providerKey'], MailConnectorMetadata>;
  readonly #readFolders: ReadFolders;
  readonly #createMailboxKey: () => string;
  readonly #onChange: () => void;

  public constructor(input: {
    readonly configs: MailboxConfigStorePort;
    readonly credentials: WritableCredentialVault;
    readonly runtimeState: MailboxRuntimeStatePort;
    readonly metadata: readonly MailConnectorMetadata[];
    readonly readFolders: ReadFolders;
    readonly createMailboxKey: () => string;
    readonly onChange?: () => void;
  }) {
    this.#configs = input.configs;
    this.#credentials = input.credentials;
    this.#runtimeState = input.runtimeState;
    this.#metadata = new Map(input.metadata.map((item) => [item.providerKey, item] as const));
    this.#readFolders = input.readFolders;
    this.#createMailboxKey = input.createMailboxKey;
    this.#onChange = input.onChange ?? (() => undefined);
  }

  /** 设置快照只读取一次配置，按账号补充本地展示地址和同步状态。 */
  public async snapshot(): Promise<MailboxSettingsSnapshot> {
    const mailboxes = await this.#configs.list();
    const views = await Promise.all(mailboxes.map((mailbox) => this.#view(mailbox)));
    return { configurationPath: this.#configs.filePath ?? null, mailboxes: views };
  }

  /** 仅从已保存的连接读取目录，整次查询共用一个超时，不变更配置或同步游标。 */
  public async listFolders(
    mailboxKey: string,
    signal: AbortSignal,
  ): Promise<readonly MailboxFolderOption[]> {
    const mailbox = await this.#find(mailboxKey);
    try {
      // 1、凭据引用与供应商由本地配置决定，禁止客户端指定连接参数。
      const timeoutMs = 15_000;
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
      deadline.throwIfAborted();
      const folders = await this.#readFolders(mailbox.providerKey, {
        mailboxKey,
        credentialRef: mailbox.credentialRef,
        signal: deadline,
        timeoutMs,
      });
      deadline.throwIfAborted();
      // 2、收件箱置顶，其他目录保留供应商顺序。同名目录按标识区分。
      const options = new Map<string, MailboxFolderOption>();
      let inbox: MailboxFolderOption | undefined;
      for (const raw of folders) {
        const folder = mailFolderSchema.parse(raw);
        if (!folder.selectable || !folderIdSchema.safeParse(folder.id).success) continue;
        const { id, displayName, kind } = folder;
        if (kind === 'inbox') inbox = { id, displayName: '收件箱' };
        else if (!options.has(id)) options.set(id, { id, displayName });
      }
      if (inbox) {
        options.delete(inbox.id);
        return [inbox, ...options.values()];
      }
      if (options.size) return [...options.values()];
    } catch {
      // 供应商原始响应可能包含账号或凭据，与空目录统一按可重试的读取失败处理。
    }
    throw new MailboxSettingsError('folders_unavailable', '暂时无法获取邮箱文件夹。');
  }

  /** 任务记录只解析当前页仍有配置的邮箱，不访问网络或读取同步状态。 */
  public async displayAddresses(keys: ReadonlySet<string>): Promise<ReadonlyMap<string, string>> {
    if (keys.size === 0) return new Map();
    let mailboxes: readonly MailboxConfig[];
    try {
      mailboxes = await this.#configs.list();
    } catch {
      // 配置不可用时无法确认账号是否仍连接，任务记录沿用原有标识。
      return new Map();
    }
    const requested = mailboxes.filter((mailbox) => keys.has(mailbox.mailboxKey));
    const entries = await Promise.all(
      requested.map(
        async (mailbox) => [mailbox.mailboxKey, await this.#displayAddress(mailbox)] as const,
      ),
    );
    return new Map(entries);
  }

  /**
   * 受控读取已保存的 IMAP 授权码；普通邮箱快照不会包含授权码。
   * OAuth access token 与 refresh token 始终不允许回传到 Web。
   */
  public async readCredential(mailboxKey: string): Promise<string> {
    // 1、确认邮箱存在且是允许回显授权码的 IMAP 连接。
    const mailbox = await this.#find(mailboxKey);
    if (mailbox.providerKey !== 'imap') {
      throw new MailboxSettingsError(
        'credential_unavailable',
        '该邮箱使用 OAuth 凭据，不支持回显。',
      );
    }
    // 2、只读取凭据库中的 password 字段，不把其他字段暴露给 Web。
    let values: Readonly<Record<string, string>>;
    try {
      values = await this.#credentials.get(mailbox.credentialRef);
    } catch {
      throw new MailboxSettingsError('credential_unavailable', '已保存的邮箱凭据不可用。');
    }
    const password = values.password;
    if (typeof password !== 'string' || password.length === 0) {
      throw new MailboxSettingsError('credential_unavailable', '已保存的 IMAP 授权码不可用。');
    }
    return password;
  }

  /** 保存一条 IMAP/QQ 配置，并把应用专用密码写入加密凭据文件。 */
  public async createImap(input: ImapMailboxCreateInput): Promise<MailboxSettingsView> {
    const value = imapMailboxCreateSchema.parse(input);
    const mailboxKey = `imap-${this.#createMailboxKey()}`;
    const credentialRef = `os:jobhunter/mail/${mailboxKey}`;
    const config = mailboxConfigSchema.parse({
      mailboxKey,
      providerKey: 'imap',
      maskedAddress: maskAddress(value.address),
      credentialRef,
      folders: value.folders,
      initialLookbackDays: value.initialLookbackDays,
      enabled: true,
    });
    const credentialValues = {
      host: value.preset === 'qq' ? 'imap.qq.com' : (value.host ?? ''),
      port: String(value.port),
      user: value.address,
      password: value.password,
      tls: value.tls,
    };
    // 1、先写入凭据；2、再写入不含秘密的配置；3、配置失败时撤销刚写入的凭据。
    await this.#credentials.put(credentialRef, credentialValues);
    try {
      await this.#configs.upsert(config);
    } catch (error) {
      await this.#credentials.revoke(credentialRef).catch(() => undefined);
      throw error;
    }
    this.#onChange();
    return this.#view(config, credentialValues);
  }

  /** OAuth 回调已验证的地址与令牌一起加密保存，非敏感配置只保留脱敏地址。 */
  public async createOAuth(input: OAuthMailboxCreateInput): Promise<MailboxSettingsView> {
    const value = oauthMailboxCreateSchema.parse(input);
    const mailboxKey = `${value.providerKey}-${this.#createMailboxKey()}`;
    const credentialRef = `os:jobhunter/mail/${mailboxKey}`;
    const config = mailboxConfigSchema.parse({
      mailboxKey,
      providerKey: value.providerKey,
      maskedAddress: maskAddress(value.address),
      credentialRef,
      folders: value.folders,
      initialLookbackDays: value.initialLookbackDays,
      enabled: true,
    });
    const credentialValues = {
      address: value.address,
      accessToken: value.accessToken,
      ...(value.refreshToken === null ? {} : { refreshToken: value.refreshToken }),
      ...(value.expiresAt === null ? {} : { expiresAt: String(value.expiresAt) }),
      scope: value.scope,
      tokenType: value.tokenType,
    };
    // 1、令牌先进入加密凭据文件；2、再保存不含秘密的配置；3、配置失败时撤销令牌。
    await this.#credentials.put(credentialRef, credentialValues);
    try {
      await this.#configs.upsert(config);
    } catch (error) {
      await this.#credentials.revoke(credentialRef).catch(() => undefined);
      throw error;
    }
    this.#onChange();
    return this.#view(config, credentialValues);
  }

  /** 修改启停、文件夹、回溯范围，并可安全覆盖凭据库中的授权码。 */
  public async update(
    mailboxKey: string,
    input: MailboxSettingsUpdate,
  ): Promise<MailboxSettingsView> {
    const current = await this.#find(mailboxKey);
    const mutation = mailboxSettingsUpdateSchema.parse(input);
    const next = mailboxConfigSchema.parse({
      ...current,
      ...(mutation.enabled === undefined ? {} : { enabled: mutation.enabled }),
      ...(mutation.folders === undefined ? {} : { folders: mutation.folders }),
      ...(mutation.initialLookbackDays === undefined
        ? {}
        : { initialLookbackDays: mutation.initialLookbackDays }),
      ...(mutation.syncFrequency === undefined ? {} : { syncFrequency: mutation.syncFrequency }),
      ...(mutation.syncWeekday === undefined ? {} : { syncWeekday: mutation.syncWeekday }),
      ...(mutation.syncTime === undefined ? {} : { syncTime: mutation.syncTime }),
    });
    // 1、仅在服务端读取并合并旧凭据，返回视图只允许提取邮箱地址。
    let previousCredentials: Readonly<Record<string, string>> | null = null;
    if (mutation.newPassword !== undefined) {
      try {
        previousCredentials = await this.#credentials.get(current.credentialRef);
      } catch {
        throw new MailboxSettingsError('credential_unavailable', '已保存的邮箱凭据不可用。');
      }
      await this.#credentials.put(current.credentialRef, {
        ...previousCredentials,
        password: mutation.newPassword,
      });
    }
    // 2、写入非敏感配置；若文件写入失败，恢复本次更新前的凭据，避免两处状态不一致。
    try {
      await this.#configs.upsert(next);
    } catch (error) {
      if (previousCredentials !== null) {
        await this.#credentials
          .put(current.credentialRef, previousCredentials)
          .catch(() => undefined);
      }
      throw error;
    }
    this.#onChange();
    return this.#view(next, previousCredentials);
  }

  /** 断开邮箱：先撤销凭据，再移除配置和游标；重复调用保持幂等。 */
  public async disconnect(mailboxKey: string): Promise<void> {
    const current = await this.#find(mailboxKey);
    await this.#credentials.revoke(current.credentialRef);
    await this.#configs.remove(mailboxKey);
    await this.#runtimeState.remove?.(mailboxKey);
    this.#onChange();
  }

  async #find(mailboxKey: string): Promise<MailboxConfig> {
    const value = (await this.#configs.list()).find((item) => item.mailboxKey === mailboxKey);
    if (!value) throw new MailboxSettingsError('not_found', '邮箱配置不存在。');
    return value;
  }

  /** 只读取提供方对应的地址字段，旧凭据缺少地址或单个账号解密失败时使用脱敏值。 */
  async #displayAddress(
    config: MailboxConfig,
    saved?: Readonly<Record<string, string>> | null,
  ): Promise<string> {
    try {
      const values = saved ?? (await this.#credentials.get(config.credentialRef));
      const address = mailboxAddressSchema.safeParse(
        config.providerKey === 'imap' ? values.user : values.address,
      );
      return address.success ? address.data : config.maskedAddress;
    } catch {
      return config.maskedAddress;
    }
  }

  /** 创建与修改授权码时复用本次已保存的凭据，避免重复解密。 */
  async #view(
    config: MailboxConfig,
    saved?: Readonly<Record<string, string>> | null,
  ): Promise<MailboxSettingsView> {
    const [runtime, displayAddress] = await Promise.all([
      this.#runtimeState.read(config.mailboxKey),
      this.#displayAddress(config, saved),
    ]);
    return {
      mailboxKey: config.mailboxKey,
      providerKey: config.providerKey,
      maskedAddress: config.maskedAddress,
      displayAddress,
      folders: config.folders,
      initialLookbackDays: config.initialLookbackDays,
      syncFrequency: config.syncFrequency ?? 'daily',
      syncWeekday: config.syncWeekday ?? defaultSyncWeekday,
      syncTime: config.syncTime ?? '03:00',
      enabled: config.enabled,
      supportStatus: this.#metadata.get(config.providerKey)?.supportStatus ?? 'experimental',
      syncStatus: syncStatus(runtime),
      lastSuccessAt: runtime?.lastSuccessAt ?? null,
      lastFailureAt: runtime?.lastFailureAt ?? null,
      lastErrorCategory: runtime?.lastErrorCategory ?? null,
    };
  }
}

function maskAddress(value: string): string {
  const [local, domain] = value.split('@');
  if (!local || !domain) throw new MailboxSettingsError('invalid', '邮箱地址无效。');
  return `${local.slice(0, 1)}***@${domain}`;
}

function syncStatus(state: MailboxRuntimeState | null): MailboxSettingsView['syncStatus'] {
  if (!state) return 'not_synced';
  if (state.lastErrorCategory === 'authentication_required') return 'auth_required';
  if (
    state.lastFailureAt !== null &&
    (state.lastSuccessAt === null || state.lastFailureAt > state.lastSuccessAt)
  )
    return 'failed';
  return 'ready';
}
