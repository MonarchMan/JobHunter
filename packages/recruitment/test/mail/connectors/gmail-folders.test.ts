import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MailChangePage } from '@jobhunter/recruitment/mail-contracts';
import { GmailConnector } from '../../../src/mail/connectors/gmail.js';

const context = { mailboxKey: 'fixture', credentialRef: 'fixture-ref' };
const fetcher = vi.fn<typeof fetch>();

/** 只返回合成数据，记录实际提交给 Gmail 的路径和查询参数。 */
function gmail(...responses: unknown[]): GmailConnector {
  vi.stubGlobal('fetch', fetcher);
  for (const body of responses)
    fetcher.mockResolvedValueOnce(body instanceof Response ? body : Response.json(body));
  return new GmailConnector({
    get: () => Promise.resolve({ accessToken: 'fixture-token' }),
    replaceIfCurrent: vi.fn(),
  });
}

/** 从已拦截的请求中读取 URL，不触发额外网络访问。 */
function requestedUrls(): URL[] {
  return fetcher.mock.calls.map((args) => new URL(new Request(...args).url));
}

/** 读取完整一轮以检查回溯、增量之间的去重与游标。 */
async function scan(
  connector: GmailConnector,
  folders: string[],
  cursor: unknown = null,
): Promise<MailChangePage[]> {
  const pages: MailChangePage[] = [];
  for await (const page of connector.discoverChanges(context, {
    mailboxKey: context.mailboxKey,
    folders,
    cursor,
    lookbackDays: 30,
  })) {
    pages.push(page);
  }
  return pages;
}

afterEach(() => {
  vi.unstubAllGlobals();
  fetcher.mockReset();
});

describe('Gmail 文件夹选择', () => {
  it('保留标签 ID 和完整名称，过滤垃圾邮件及回收站，目录查询不读邮件', async () => {
    const connector = gmail({
      labels: [
        { id: 'INBOX', name: 'INBOX', type: 'system' },
        { id: 'SPAM', name: 'Spam', type: 'system' },
        { id: 'TRASH', name: 'Trash', type: 'system' },
        { id: 'SENT', name: 'Sent', type: 'system' },
        { id: 'Label_7', name: '招聘/校招, 实习', type: 'user' },
      ],
    });
    await expect(connector.listFolders(context)).resolves.toEqual([
      { id: 'INBOX', displayName: 'INBOX', kind: 'inbox', selectable: true },
      { id: 'SENT', displayName: 'Sent', kind: 'system', selectable: true },
      { id: 'Label_7', displayName: '招聘/校招, 实习', kind: 'user', selectable: true },
    ]);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(requestedUrls()[0]?.pathname).toBe('/gmail/v1/users/me/labels');
  });

  it('按每个 ID 分页取并集，每页检查点独立，跨标签和增量不重复读取', async () => {
    const connector = gmail(
      { historyId: '10' },
      { messages: [{ id: 'both' }], nextPageToken: 'next' },
      { id: 'both', labelIds: ['INBOX', 'Label_7'] },
      { messages: [{ id: 'inbox' }] },
      { id: 'inbox', labelIds: ['INBOX'] },
      { messages: [{ id: 'both' }, { id: 'custom' }] },
      { id: 'custom', labelIds: ['UNREAD', 'Label_7'] },
      { history: [{ messagesAdded: [{ message: { id: 'custom' } }] }], historyId: '11' },
    );
    const pages = await scan(connector, ['INBOX', 'Label_7', 'Label_7', 'TRASH']);
    expect(
      pages.map((page) => page.messages.map((ref) => [ref.externalMessageKey, ref.folderId])),
    ).toEqual([[['both', 'INBOX']], [['inbox', 'INBOX']], [['custom', 'Label_7']], []]);
    expect(new Set(pages.map((page) => JSON.stringify(page.nextCursor))).size).toBe(4);
    const urls = requestedUrls();
    const queries = urls
      .filter((url) => url.pathname.endsWith('/messages'))
      .map((url) => url.searchParams);
    expect(queries.map((q) => [q.getAll('labelIds'), q.get('pageToken')])).toEqual([
      [['INBOX'], null],
      [['INBOX'], 'next'],
      [['Label_7'], null],
    ]);
    for (const query of queries) {
      expect(query.get('q')).toMatch(/^after:\d+$/u);
      expect(query.get('includeSpamTrash')).toBe('false');
    }
    expect(urls.at(-1)?.searchParams.get('startHistoryId')).toBe('10');
    expect(fetcher).toHaveBeenCalledTimes(8);
  });

  it('增量按当前标签核验缺少标签的历史事件，接收后来加入的标签并排除移出范围的邮件', async () => {
    const connector = gmail(
      {
        historyId: '22',
        history: [
          { messagesAdded: ['new', 'other', 'junk', 'trash'].map((id) => ({ message: { id } })) },
          { messages: [{ id: 'excluded', labelIds: ['Label_7', 'SPAM'] }, { id: 'deleted' }] },
          { labelsAdded: [{ message: { id: 'tagged' }, labelIds: ['Label_7'] }] },
          { labelsAdded: [{ message: { id: 'ignore' }, labelIds: ['UNREAD'] }] },
        ],
      },
      { id: 'new', labelIds: ['INBOX', 'Label_7'] },
      { id: 'other', labelIds: ['INBOX'] },
      { id: 'junk', labelIds: ['Label_7', 'SPAM'] },
      { id: 'trash', labelIds: ['TRASH', 'Label_7'] },
      new Response(null, { status: 404 }),
      { id: 'tagged', labelIds: ['Label_7'] },
    );
    const pages = await scan(connector, ['Label_7'], {
      historyId: '20',
      labelIds: ['INBOX', 'Label_7'],
    });
    const params = requestedUrls()[0]?.searchParams;
    expect(params?.getAll('historyTypes')).toEqual(['messageAdded', 'labelAdded']);
    expect(params?.get('startHistoryId')).toBe('20');
    expect(pages).toMatchObject([
      {
        messages: [
          { externalMessageKey: 'new', folderId: 'Label_7' },
          { externalMessageKey: 'tagged', folderId: 'Label_7' },
        ],
        nextCursor: { historyId: '22', labelIds: ['Label_7'] },
        hasMore: false,
      },
    ]);
    expect(fetcher).toHaveBeenCalledTimes(7);
  });

  it('新增标签时补扫历史窗口，重新排序不触发重复回溯', async () => {
    const connector = gmail(
      { historyId: '31' },
      {},
      { messages: [{ id: 'old' }] },
      { id: 'old', labelIds: ['Label_7'] },
      { historyId: '32' },
      { historyId: '33' },
    );
    const pages = await scan(connector, ['INBOX', 'Label_7'], {
      historyId: '30',
      labelIds: ['INBOX'],
    });
    expect(pages[0]?.messages[0]?.externalMessageKey).toBe('old');
    const resumed = await scan(connector, ['Label_7', 'INBOX'], pages.at(-1)?.nextCursor);
    expect(resumed).toMatchObject([{ messages: [], nextCursor: { historyId: '33' } }]);
    expect(fetcher).toHaveBeenCalledTimes(6);
  });
});
