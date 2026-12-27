import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImapConnector } from '../../../src/mail/connectors/imap.js';

// 目录查询不需要打开邮件文件夹，夹具仅暴露连接、列目录和关闭能力。
const imap = vi.hoisted(() => ({
  connect: vi.fn(),
  logout: vi.fn(),
  list: vi.fn(),
  close: vi.fn(),
  on: vi.fn(),
}));

vi.mock('imapflow', () => ({
  ImapFlow: class {
    public connect = imap.connect;
    public logout = imap.logout;
    public list = imap.list;
    public close = imap.close;
    public on = imap.on;
  },
}));

const context = { mailboxKey: 'mailbox-1', credentialRef: 'credential-1' };

/** 使用独立的合成凭据，目录请求不会连接真实服务。 */
function createConnector(): ImapConnector {
  imap.connect.mockResolvedValue(undefined);
  imap.logout.mockResolvedValue(undefined);
  return new ImapConnector(() =>
    Promise.resolve({ host: 'imap.example.test', user: 'fixture', password: 'fixture' }),
  );
}

afterEach(() => {
  vi.resetAllMocks();
});

describe('IMAP 文件夹目录', () => {
  it('统一收件箱标识，保留同名子目录路径，排除不可读、垃圾及已删除项', async () => {
    imap.list.mockResolvedValue([
      { path: 'inbox', flags: new Set() },
      { path: '校招/面试,通知', name: '面试,通知', flags: new Set() },
      { path: '实习/面试,通知', name: '面试,通知', flags: new Set() },
      { path: '已删除岗位', flags: new Set() },
      { path: '过期订阅', listed: false, flags: new Set() },
      { path: '目录分组', flags: new Set(['\\NoSelect']) },
      { path: '已移除', flags: new Set(['\\NonExistent']) },
      { path: '不可见', specialUse: '\\Junk', flags: new Set() },
      { path: '回收', flags: new Set(['\\Trash']) },
      { path: 'SPAM', flags: new Set() },
      { path: 'Deleted Items', flags: new Set() },
      { path: '邮箱/垃圾邮件', name: '垃圾邮件', flags: new Set() },
      { path: '已删除', flags: new Set() },
    ]);
    const controller = new AbortController();
    const result = await createConnector().listFolders({ ...context, signal: controller.signal });
    expect(result).toEqual([
      { id: 'INBOX', displayName: '收件箱', kind: 'inbox', selectable: true },
      { id: '校招/面试,通知', displayName: '校招/面试,通知', kind: 'user', selectable: true },
      { id: '实习/面试,通知', displayName: '实习/面试,通知', kind: 'user', selectable: true },
      { id: '已删除岗位', displayName: '已删除岗位', kind: 'user', selectable: true },
    ]);
    controller.abort();
    expect(imap.close).not.toHaveBeenCalled();
    expect(imap.logout).toHaveBeenCalledOnce();
  });

  it('目录读取失败时释放连接，避免把供应商原文作为错误消息返回', async () => {
    imap.list.mockRejectedValue(new Error('private response'));
    await expect(createConnector().listFolders(context)).rejects.toMatchObject({
      category: 'network_temporary',
      message: 'Unable to list IMAP folders.',
    });
    expect(imap.logout).toHaveBeenCalledOnce();
  });

  it('用户取消读取时立即关闭套接字，区分主动取消和网络故障', async () => {
    const controller = new AbortController();
    imap.list.mockImplementation(() => {
      controller.abort();
      return Promise.reject(new Error('closed'));
    });
    await expect(
      createConnector().listFolders({ ...context, signal: controller.signal }),
    ).rejects.toMatchObject({ category: 'cancelled' });
    expect(imap.close).toHaveBeenCalledOnce();
  });

  it('目录请求超时会中断正在等待响应的连接', async () => {
    imap.list.mockImplementation(
      () =>
        new Promise((_, reject) => {
          imap.close.mockImplementation(() => {
            reject(new Error('closed'));
          });
        }),
    );
    await expect(
      createConnector().listFolders({ ...context, timeoutMs: 10 }),
    ).rejects.toMatchObject({
      category: 'network_temporary',
    });
    expect(imap.close).toHaveBeenCalledOnce();
  });
});
