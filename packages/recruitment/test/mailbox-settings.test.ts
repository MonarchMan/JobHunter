import { describe, expect, it, vi } from 'vitest';
import {
  imapMailboxCreateSchema,
  MailboxSettingsService,
  type MailboxConfigStorePort,
  type MailboxRuntimeStatePort,
} from '../src/mail/application/mailbox-settings-service.js';
import type {
  MailConnectorMetadata,
  MailboxConfig,
  MailboxRuntimeState,
  WritableCredentialVault,
} from '@jobhunter/recruitment/mail-contracts';

class MemoryConfigStore implements MailboxConfigStorePort {
  readonly values: MailboxConfig[] = [];
  readonly filePath = 'C:/test/mailboxes.json';

  public list(): Promise<readonly MailboxConfig[]> {
    return Promise.resolve(this.values.map((value) => ({ ...value, folders: [...value.folders] })));
  }

  public upsert(config: MailboxConfig): Promise<void> {
    const index = this.values.findIndex((value) => value.mailboxKey === config.mailboxKey);
    if (index < 0) this.values.push(config);
    else this.values[index] = config;
    return Promise.resolve();
  }

  public remove(mailboxKey: string): Promise<void> {
    const index = this.values.findIndex((value) => value.mailboxKey === mailboxKey);
    if (index >= 0) this.values.splice(index, 1);
    return Promise.resolve();
  }
}

class MemoryCredentials implements WritableCredentialVault {
  readonly values = new Map<string, Readonly<Record<string, string>>>();
  readonly revoked: string[] = [];

  public put(ref: string, values: Readonly<Record<string, string>>): Promise<void> {
    this.values.set(ref, values);
    return Promise.resolve();
  }

  public get(ref: string): Promise<Readonly<Record<string, string>>> {
    const value = this.values.get(ref);
    if (!value) throw new Error('missing');
    return Promise.resolve(value);
  }

  public revoke(ref: string): Promise<void> {
    this.revoked.push(ref);
    this.values.delete(ref);
    return Promise.resolve();
  }
}

class MemoryRuntime implements MailboxRuntimeStatePort {
  readonly values = new Map<string, MailboxRuntimeState>();
  readonly removed: string[] = [];

  public read(mailboxKey: string): Promise<MailboxRuntimeState | null> {
    return Promise.resolve(this.values.get(mailboxKey) ?? null);
  }

  public remove(mailboxKey: string): Promise<void> {
    this.removed.push(mailboxKey);
    this.values.delete(mailboxKey);
    return Promise.resolve();
  }
}

const metadata: readonly MailConnectorMetadata[] = [
  {
    providerKey: 'gmail',
    version: 'test',
    authKind: 'oauth',
    incrementalMode: 'history',
    folderMode: 'labels',
    supportsStableMessageId: true,
    supportStatus: 'experimental',
  },
  {
    providerKey: 'microsoft-graph',
    version: 'test',
    authKind: 'oauth',
    incrementalMode: 'delta',
    folderMode: 'folders',
    supportsStableMessageId: true,
    supportStatus: 'experimental',
  },
  {
    providerKey: 'imap',
    version: 'test',
    authKind: 'app_password',
    incrementalMode: 'imap_uid',
    folderMode: 'folders',
    supportsStableMessageId: true,
    supportStatus: 'experimental',
  },
];

describe('MailboxSettingsService', () => {
  it('只按本地凭据列出可选目录，收件箱置顶，选中的路径在配置中原样保留', async () => {
    const configs = new MemoryConfigStore();
    const runtime = new MemoryRuntime();
    const readFolders = vi.fn().mockResolvedValue([
      { id: '组/笔试,面试 ', displayName: '笔试,面试', kind: 'user', extra: 'private' },
      { id: '组', displayName: '组', selectable: false },
      { id: 'INBOX', displayName: 'Inbox', kind: 'inbox' },
      { id: 'INBOX', displayName: 'Inbox', kind: 'inbox' },
    ]);
    const service = new MailboxSettingsService({
      configs,
      credentials: new MemoryCredentials(),
      runtimeState: runtime,
      metadata,
      readFolders,
      createMailboxKey: () => 'folders',
    });
    const mailbox = await service.createImap(
      imapMailboxCreateSchema.parse({ preset: 'qq', address: 'test@qq.com', password: 'private' }),
    );
    const { mailboxKey } = mailbox;
    expect(mailbox.folders).toEqual(['INBOX']);
    await service.snapshot();
    const { signal } = new AbortController();
    await expect(service.listFolders('missing', signal)).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(readFolders).not.toHaveBeenCalled();
    await expect(service.listFolders(mailboxKey, signal)).resolves.toEqual([
      { id: 'INBOX', displayName: '收件箱' },
      { id: '组/笔试,面试 ', displayName: '笔试,面试' },
    ]);
    expect(readFolders).toHaveBeenCalledWith('imap', {
      mailboxKey,
      credentialRef: 'os:jobhunter/mail/imap-folders',
      timeoutMs: 15_000,
      signal: expect.any(AbortSignal) as unknown,
    });
    expect(configs.values[0]?.folders).toEqual(['INBOX']);
    const folders = ['INBOX', '组/笔试,面试 '];
    await service.update(mailboxKey, { folders });
    for (const invalid of [
      [],
      [' '],
      ['INBOX', 'INBOX'],
      Array.from({ length: 21 }, (_, i) => String(i)),
    ]) {
      await expect(service.update(mailboxKey, { folders: invalid })).rejects.toThrow();
    }

    // 空列表、连接失败及取消只影响本次查询；不泄露原始错误，也不清除已保存的范围。
    readFolders.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('private'));
    for (const requestSignal of [signal, signal, AbortSignal.abort()]) {
      await expect(service.listFolders(mailboxKey, requestSignal)).rejects.toMatchObject({
        code: 'folders_unavailable',
        message: '暂时无法获取邮箱文件夹。',
      });
    }
    expect(readFolders).toHaveBeenCalledTimes(3);
    expect(configs.values[0]?.folders).toEqual(folders);
    expect(runtime.removed).toEqual([]);
  });

  it('IMAP 设置显示登录地址，普通配置只保留脱敏地址，快照不包含授权码', async () => {
    const configs = new MemoryConfigStore();
    const credentials = new MemoryCredentials();
    const runtime = new MemoryRuntime();
    const service = new MailboxSettingsService({
      configs,
      credentials,
      runtimeState: runtime,
      metadata,
      readFolders: vi.fn(),
      createMailboxKey: () => 'abc123',
    });

    const mailbox = await service.createImap({
      preset: 'qq',
      address: '123456789@qq.com',
      password: 'authorization-code',
      port: 993,
      tls: 'ssl',
      folders: ['INBOX'],
      initialLookbackDays: 90,
    });

    expect(mailbox.maskedAddress).toBe('1***@qq.com');
    expect(mailbox.displayAddress).toBe('123456789@qq.com');
    const snapshot = await service.snapshot();
    expect(snapshot.mailboxes).toEqual([mailbox]);
    expect(JSON.stringify(snapshot)).not.toContain('authorization-code');
    expect(JSON.stringify(configs.values)).not.toContain('123456789@qq.com');
    expect(configs.values[0]).not.toHaveProperty('password');
    expect(JSON.stringify(configs.values)).not.toContain('authorization-code');
    expect(credentials.values.has(`os:jobhunter/mail/${mailbox.mailboxKey}`)).toBe(true);
    expect(credentials.values.size).toBe(1);
    expect([...credentials.values.values()][0]).toMatchObject({
      host: 'imap.qq.com',
      user: '123456789@qq.com',
      password: 'authorization-code',
    });
    expect(await service.readCredential(mailbox.mailboxKey)).toBe('authorization-code');
  });

  it('updates enabled state and revokes credentials when disconnected', async () => {
    const configs = new MemoryConfigStore();
    const credentials = new MemoryCredentials();
    const runtime = new MemoryRuntime();
    const service = new MailboxSettingsService({
      configs,
      credentials,
      runtimeState: runtime,
      metadata,
      readFolders: vi.fn(),
      createMailboxKey: () => 'disconnect-me',
    });
    const mailbox = await service.createImap({
      preset: 'qq',
      address: 'u@qq.com',
      password: 'secret',
      port: 993,
      tls: 'ssl',
      folders: ['INBOX'],
      initialLookbackDays: 90,
    });

    const paused = await service.update(mailbox.mailboxKey, { enabled: false });
    expect(paused.enabled).toBe(false);
    expect(paused.displayAddress).toBe('u@qq.com');
    await service.disconnect(mailbox.mailboxKey);
    expect(await service.displayAddresses(new Set([mailbox.mailboxKey]))).toEqual(new Map());
    expect(configs.values).toHaveLength(0);
    expect(credentials.revoked).toHaveLength(1);
    expect(runtime.removed).toEqual([mailbox.mailboxKey]);
  });

  it('OAuth 已验证地址与令牌一起加密保存，快照只提取地址', async () => {
    const configs = new MemoryConfigStore();
    const credentials = new MemoryCredentials();
    const service = new MailboxSettingsService({
      configs,
      credentials,
      runtimeState: new MemoryRuntime(),
      metadata,
      readFolders: vi.fn(),
      createMailboxKey: () => 'oauth-mailbox',
    });

    const mailbox = await service.createOAuth({
      providerKey: 'gmail',
      address: 'candidate@gmail.com',
      accessToken: 'access-secret',
      refreshToken: 'refresh-secret',
      expiresAt: 1_800_000,
      scope: 'gmail.readonly',
      tokenType: 'Bearer',
      folders: ['INBOX'],
      initialLookbackDays: 90,
    });

    expect(mailbox).toMatchObject({
      providerKey: 'gmail',
      maskedAddress: 'c***@gmail.com',
      displayAddress: 'candidate@gmail.com',
      folders: ['INBOX'],
    });
    const snapshot = await service.snapshot();
    expect(snapshot.mailboxes).toEqual([mailbox]);
    expect(JSON.stringify(snapshot)).not.toContain('access-secret');
    expect(JSON.stringify(snapshot)).not.toContain('refresh-secret');
    expect(JSON.stringify(configs.values)).not.toContain('candidate@gmail.com');
    expect(JSON.stringify(configs.values)).not.toContain('access-secret');
    expect(JSON.stringify(configs.values)).not.toContain('refresh-secret');
    expect(credentials.values.get(`os:jobhunter/mail/${mailbox.mailboxKey}`)).toEqual({
      address: 'candidate@gmail.com',
      accessToken: 'access-secret',
      refreshToken: 'refresh-secret',
      expiresAt: '1800000',
      scope: 'gmail.readonly',
      tokenType: 'Bearer',
    });
  });

  it('updates a saved authorization code without exposing or replacing other credential fields', async () => {
    const configs = new MemoryConfigStore();
    const credentials = new MemoryCredentials();
    let changes = 0;
    const service = new MailboxSettingsService({
      configs,
      credentials,
      runtimeState: new MemoryRuntime(),
      metadata,
      readFolders: vi.fn(),
      createMailboxKey: () => 'editable',
      onChange: () => {
        changes += 1;
      },
    });
    const mailbox = await service.createImap({
      preset: 'qq',
      address: 'editable@qq.com',
      password: 'old-code',
      port: 993,
      tls: 'ssl',
      folders: ['INBOX'],
      initialLookbackDays: 90,
    });

    const updated = await service.update(mailbox.mailboxKey, {
      folders: ['INBOX', '招聘'],
      initialLookbackDays: 120,
      syncFrequency: 'weekly',
      syncWeekday: 0,
      syncTime: '08:15',
      newPassword: 'new-code',
    });

    expect(updated).toMatchObject({ folders: ['INBOX', '招聘'], initialLookbackDays: 120 });
    expect(mailbox.syncWeekday).toBe(1);
    expect(updated).toMatchObject({ syncFrequency: 'weekly', syncWeekday: 0, syncTime: '08:15' });
    expect((await service.snapshot()).mailboxes[0]?.syncWeekday).toBe(0);
    for (const syncWeekday of [-1, 1.5, 7]) {
      await expect(service.update(mailbox.mailboxKey, { syncWeekday })).rejects.toThrow();
    }
    expect(updated.displayAddress).toBe('editable@qq.com');
    expect(changes).toBe(2);
    expect(credentials.values.get(`os:jobhunter/mail/${mailbox.mailboxKey}`)).toEqual({
      host: 'imap.qq.com',
      port: '993',
      user: 'editable@qq.com',
      password: 'new-code',
      tls: 'ssl',
    });
    expect(JSON.stringify(updated)).not.toContain('new-code');
    expect(JSON.stringify(configs.values)).not.toContain('new-code');
  });

  it('只解析请求且已配置的邮箱，凭据缺失、过旧或无效时逐个使用脱敏地址', async () => {
    const configs = new MemoryConfigStore();
    const credentials = new MemoryCredentials();
    const runtime = new MemoryRuntime();
    const service = new MailboxSettingsService({
      configs,
      credentials,
      runtimeState: runtime,
      metadata,
      readFolders: vi.fn(),
      createMailboxKey: () => 'unused',
    });
    for (const key of ['imap', 'graph', 'legacy', 'invalid', 'missing', 'other']) {
      await configs.upsert({
        mailboxKey: key,
        providerKey: key === 'imap' ? 'imap' : 'microsoft-graph',
        maskedAddress: key.slice(0, 1) + '***@example.test',
        credentialRef: 'ref-' + key,
        folders: ['inbox'],
        initialLookbackDays: 30,
        enabled: true,
      });
    }
    await credentials.put('ref-imap', { user: 'imap@example.test', password: 'secret' });
    await credentials.put('ref-graph', { address: 'graph@example.test' });
    await credentials.put('ref-legacy', { accessToken: 'private@example.test' });
    await credentials.put('ref-invalid', { address: 'invalid' });
    const list = vi.spyOn(configs, 'list');
    const get = vi.spyOn(credentials, 'get');
    const read = vi.spyOn(runtime, 'read');
    expect(await service.displayAddresses(new Set())).toEqual(new Map());
    expect(list).not.toHaveBeenCalled();
    const keys = new Set(['imap', 'graph', 'legacy', 'invalid', 'missing', 'unknown']);
    expect(await service.displayAddresses(keys)).toEqual(
      new Map([
        ['imap', 'imap@example.test'],
        ['graph', 'graph@example.test'],
        ['legacy', 'l***@example.test'],
        ['invalid', 'i***@example.test'],
        ['missing', 'm***@example.test'],
      ]),
    );
    expect(list).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(5);
    expect(get).not.toHaveBeenCalledWith('ref-other');
    expect(read).not.toHaveBeenCalled();
    list.mockRejectedValueOnce(new Error('unavailable'));
    expect(await service.displayAddresses(keys)).toEqual(new Map());
  });

  it('never exposes OAuth tokens through the credential read endpoint', async () => {
    const credentials = new MemoryCredentials();
    const service = new MailboxSettingsService({
      configs: new MemoryConfigStore(),
      credentials,
      runtimeState: new MemoryRuntime(),
      metadata,
      readFolders: vi.fn(),
      createMailboxKey: () => 'oauth-only',
    });
    const mailbox = await service.createOAuth({
      providerKey: 'gmail',
      address: 'candidate@gmail.com',
      accessToken: 'access-secret',
      refreshToken: 'refresh-secret',
      expiresAt: null,
      scope: 'gmail.readonly',
      tokenType: 'Bearer',
      folders: ['INBOX'],
      initialLookbackDays: 90,
    });

    await expect(service.readCredential(mailbox.mailboxKey)).rejects.toMatchObject({
      code: 'credential_unavailable',
    });
  });
});
