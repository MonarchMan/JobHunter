import { afterEach, describe, expect, it, vi } from 'vitest';
import { MicrosoftGraphConnector } from '../../../src/mail/connectors/graph.js';

const context = { mailboxKey: 'fixture', credentialRef: 'fixture-ref' };
const root = 'https://graph.microsoft.com/v1.0/me/mailFolders';
const fetcher = vi.fn<typeof fetch>();
const graph = new MicrosoftGraphConnector({
  get: () => Promise.resolve({ accessToken: 'fixture-token' }),
  replaceIfCurrent: () => Promise.resolve(false),
});

/** 系统目录名称仅用于寻址，列表页返回的 ID 和显示名均不包含协议名称。 */
function mockSystemFolders(): void {
  vi.stubGlobal('fetch', fetcher);
  fetcher
    .mockResolvedValueOnce(Response.json({ id: 'A+1=' }))
    .mockResolvedValueOnce(Response.json({ id: 'B' }))
    .mockResolvedValueOnce(Response.json({ id: 'C' }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  fetcher.mockReset();
});

describe('Microsoft Graph 邮箱文件夹', () => {
  it('按系统 ID 识别本地化目录，遍历分页与子目录并跳过不可选分支', async () => {
    mockSystemFolders();
    const next = `${root}?$skiptoken=page2`;
    fetcher
      .mockResolvedValueOnce(
        Response.json({
          value: [
            { id: 'A+1=', displayName: '收信箱', childFolderCount: 1 },
            { id: 'B', displayName: '迷惑メール', childFolderCount: 1 },
            { id: 'C', displayName: '已删除邮件', childFolderCount: 1 },
            { id: 'D', displayName: '隐藏', isHidden: true, childFolderCount: 1 },
            { id: 'E', displayName: '搜索', '@odata.type': '#microsoft.graph.mailSearchFolder' },
          ],
          '@odata.nextLink': next,
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          value: [
            { id: 'A+1=', displayName: '收信箱', childFolderCount: 1 },
            { id: 'F', displayName: 'Inbox' },
          ],
        }),
      )
      .mockResolvedValueOnce(Response.json({ value: [{ id: 'G', displayName: '面试,招聘' }] }));
    await expect(graph.listFolders(context)).resolves.toEqual([
      { id: 'inbox', displayName: '收信箱', kind: 'inbox', selectable: true },
      { id: 'F', displayName: 'Inbox', kind: 'user', selectable: true },
      { id: 'G', displayName: '收信箱 / 面试,招聘', kind: 'user', selectable: true },
    ]);
    expect(fetcher.mock.calls.map(([url]) => new Request(url).url.split('?')[0])).toEqual([
      `${root}/inbox`,
      `${root}/junkemail`,
      `${root}/deleteditems`,
      root,
      root,
      `${root}/A%2B1%3D/childFolders`,
    ]);
    expect(fetcher.mock.calls[4]?.[0]).toBe(next);
  });

  it('无法识别系统目录时不返回未过滤的列表', async () => {
    vi.stubGlobal('fetch', fetcher);
    fetcher.mockResolvedValueOnce(Response.json({ displayName: '收件箱' }));
    await expect(graph.listFolders(context)).rejects.toMatchObject({ category: 'parse_changed' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('拒绝跨域续页，在发送令牌前终止', async () => {
    mockSystemFolders();
    fetcher.mockResolvedValueOnce(
      Response.json({ value: [], '@odata.nextLink': 'https://invalid.example/folders' }),
    );
    await expect(graph.listFolders(context)).rejects.toMatchObject({ category: 'cursor_invalid' });
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it('目录分页出现循环时中止，避免重复请求或保存半份目录', async () => {
    mockSystemFolders();
    const page = { value: [], '@odata.nextLink': `${root}?$skiptoken=loop` };
    fetcher.mockResolvedValueOnce(Response.json(page)).mockResolvedValueOnce(Response.json(page));
    await expect(graph.listFolders(context)).rejects.toMatchObject({ category: 'parse_changed' });
    expect(fetcher).toHaveBeenCalledTimes(5);
  });

  it('健康检查仅访问收件箱元数据', async () => {
    vi.stubGlobal('fetch', fetcher);
    fetcher.mockResolvedValueOnce(Response.json({ id: 'A+1=' }));
    await expect(graph.healthCheck(context)).resolves.toMatchObject({ status: 'healthy' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe(`${root}/inbox?$select=id`);
  });
});
