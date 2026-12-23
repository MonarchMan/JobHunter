import type { Page } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import type {
  SourcePageCollection,
  SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { readMokaPublicPage } from '../../src/sources/shared/moka/public-page.js';

/** 模拟已取得标题的详情页，独立控制职位信息与空白富文本的渲染结果。 */
function readBlankDetail(
  html: string,
  employment: string,
  body = '\n',
  checkMedia = false,
): Promise<SourcePageCollection> {
  const request: SourcePageCollectionRequest = {
    sourceKey: 'pwrd.social',
    requestId: 'fixture',
    url: 'https://example.com/social-recruitment/sample/123/#/job/11223344-1234-4000-8000-123456789012',
    allowedHosts: ['example.com'],
    signal: new AbortController().signal,
    timeoutMs: 1000,
    maximumPages: 1,
    maximumResponseBytes: 1024 * 1024,
    listEndpointPath: '/api/outer/ats-apply/website/jobs/v2',
    responseShape: 'moka-public-page',
    ...(checkMedia ? { mokaExpandedCards: 'verify-body' as const } : {}),
  };
  const locator = {
    first: vi.fn().mockReturnThis(),
    locator: vi.fn().mockReturnThis(),
    count: vi.fn().mockResolvedValue(0),
    waitFor: vi.fn().mockResolvedValue(undefined),
    getAttribute: vi.fn().mockResolvedValue('游戏投放'),
    evaluateAll: vi.fn().mockResolvedValue({ 职位性质: employment }),
    allTextContents: vi.fn().mockResolvedValue([employment]),
    innerText: vi.fn().mockResolvedValue(body),
    innerHTML: vi.fn().mockResolvedValue(html),
    isVisible: vi.fn().mockResolvedValue(false),
  };
  const page = {
    on: vi.fn(),
    off: vi.fn(),
    goto: vi.fn().mockResolvedValue({ ok: () => true, status: () => 200 }),
    url: () => request.url,
    getByText: () => locator,
    locator: () => locator,
    close: vi.fn().mockResolvedValue(undefined),
  };
  return readMokaPublicPage(page as unknown as Page, request);
}

describe('Moka 详情中的空白富文本', () => {
  it('仅按站点声明核对非标准占位词的详情附件', async () => {
    const ordinary = await readBlankDetail('', '全职', '待完善');
    expect(ordinary.pages[0]?.records[0]).not.toHaveProperty('hasEmbeddedBody');
    const checked = await readBlankDetail('', '全职', '待完善', true);
    expect(checked.pages[0]?.records[0]).toMatchObject({ hasEmbeddedBody: false });
  });

  it('用职位性质和空段落共同确认官方缺少正文', async () => {
    const result = await readBlankDetail('<p><br></p>', '全职');
    expect(result.pages[0]?.records[0]).toMatchObject({
      description: '暂无',
      hasEmbeddedBody: false,
    });
  });

  it.each([
    ['', '全职'],
    ['<p><br></p>', ''],
    ['<p><img src="poster.png"></p>', '全职'],
  ])('拒绝把未完成渲染或含图片的详情当作空正文 %s %s', async (html, employment) => {
    await expect(readBlankDetail(html, employment)).rejects.toMatchObject({
      category: 'parse_changed',
    });
  });
});
