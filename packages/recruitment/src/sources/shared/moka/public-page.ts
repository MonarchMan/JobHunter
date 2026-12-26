import type { Page } from 'playwright';
import {
  SourceError,
  type SourcePageCollection,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { isMokaPlaceholder } from './placeholder.js';
import { runBrowserRequest } from '../browser/collector.js';
import { checkMokaNavigation, checkMokaResponse, withMokaRequest } from './navigation.js';

const embeddedBodySelector =
  'img, video, audio, a[href], iframe, object, embed, svg, canvas, table';

/** 只读取 Moka 网页呈现的公开字段，直接使用导航中的页码、职位链接和详情。 */
export async function readMokaPublicPage(
  page: Page,
  request: SourcePageCollectionRequest,
): Promise<SourcePageCollection> {
  const url = new URL(request.url);
  const [route, query] = url.hash.slice(1).split('?');
  const timeout = request.timeoutMs;
  const close = (): void => {
    void page.close().catch(() => undefined);
  };
  try {
    if (
      !request.allowedHosts.includes(url.hostname) ||
      url.protocol !== 'https:' ||
      !/^\/(campus|social)-recruitment\/[\w-]+\/\d+\/?$/.test(url.pathname) ||
      !(route === '/jobs' || /^\/job\/[\da-f-]{36}$/i.test(route ?? ''))
    )
      throw new SourceError('invalid_config', 'Invalid Moka public page route.');
    request.signal.throwIfAborted();
    request.signal.addEventListener('abort', close, { once: true });
    const endpoint = new URL(
      route === '/jobs' ? request.listEndpointPath : '/api/outer/ats-apply/website/job',
      url,
    );
    return await runBrowserRequest(request, request.signal, () =>
      withMokaRequest(page, endpoint, read),
    );
  } finally {
    request.signal.removeEventListener('abort', close);
    await page.close().catch(() => undefined);
  }

  /** 门户首屏在加载前也显示「暂无职位」，须等列表响应并持续观察到正文解析结束。 */
  async function read(): Promise<SourcePageCollection> {
    const [, listResponse] = await Promise.all([
      page.goto(url.href, { waitUntil: 'domcontentloaded', timeout }).then(async (navigation) => {
        if (new URL(page.url()).origin !== url.origin)
          throw new SourceError('access_blocked', 'Moka public page left the official host.');
        await checkMokaNavigation(page, navigation);
        if (!navigation?.ok())
          throw new SourceError('access_blocked', 'Moka public page could not be opened.');
        return navigation;
      }),
      route === '/jobs'
        ? page.waitForResponse(
            (r) =>
              new URL(r.url()).origin === url.origin &&
              new URL(r.url()).pathname === request.listEndpointPath &&
              r.request().method() === 'POST',
            { timeout },
          )
        : undefined,
    ]);
    // 1、详情仅取站内 UUID、官网正文和带标签的职位信息，忽略相关推荐与投递表单。
    if (route !== '/jobs') {
      const description = page.locator('[class^="job-description-"]').first();
      await description.waitFor({ state: 'attached', timeout });
      const title = await page
        .locator('div[title][class^="title-"]')
        .first()
        .getAttribute('title', { timeout });
      const metadata = await page
        .locator('[class*="info-row-"]')
        .evaluateAll((rows) =>
          Object.fromEntries(
            rows.map((row) => [
              row.querySelector('.no-adaptive-tooltip')?.textContent.trim() ?? '',
              row.querySelector('[id="clamp-container"]')?.textContent.trim() ?? '',
            ]),
          ),
        );
      if (page.url() !== url.href || !title?.trim())
        throw new SourceError('parse_changed', 'Moka detail identity changed.');
      // 海辰社招的直辖市在标题栏单列，其他城市常用「江苏·常州市」，不混入学历和年限。
      const header = await page.locator('div[class^="info-"] > span').allTextContents();
      const headerLocations = header.filter((text) =>
        /^(?:(?:北京|天津|上海|重庆)市|[\p{Script=Han}]+[·・][\p{Script=Han}]+[市州县区])$/u.test(
          text.trim(),
        ),
      );
      let text = await description.innerText();
      // 完美世界的空富文本是已渲染的换行段落。只有详情元数据和该结构同时存在时，
      // 才按既有「暂无」占位处理；加载中的空容器和只含图片的正文仍须报告解析异常。
      if (!text.trim()) {
        if (!metadata['职位性质'] || (await description.innerHTML()).trim() !== '<p><br></p>')
          throw new SourceError('parse_changed', 'Moka detail body is not confirmed.');
        text = '暂无';
      }
      // 社招展开卡片核实及标准详情的整段占位词都须检查正文内的附件，不能把图片职位判为空。
      const bodyMedia =
        request.mokaExpandedCards === 'verify-body' || isMokaPlaceholder(text)
          ? { hasEmbeddedBody: (await description.locator(embeddedBodySelector).count()) > 0 }
          : {};
      const record = {
        id: route?.slice(5),
        title,
        description: text,
        ...bodyMedia,
        metadata,
        headerFields: [
          ...new Set(header.map((text) => text.trim()).filter((text) => text && text !== '|')),
        ],
        headerLocations: [...new Set(headerLocations)],
      };
      return {
        pages: [{ page: 1, url: page.url(), records: [record], total: 1, capturedAt: Date.now() }],
        coverage: 'complete',
      };
    }
    // 2、真实主列表不包含右栏「最新职位」。页码和下一页控件共同确认完整性。
    const number = Number(new URLSearchParams(query).get('page') ?? '1');
    const result = page.locator('[class^="results-"]');
    const anchors = result.locator('a[href^="#/job/"]');
    const empty = page.getByText(/^(暂无职位|暂无相关职位|暂无符合条件的职位|暂无匹配职位)$/);
    if (listResponse) checkMokaResponse(listResponse);
    if (!listResponse?.ok() || (await listResponse.finished()))
      throw new SourceError('temporary', 'Moka list response failed.');
    try {
      await anchors.first().waitFor({ state: 'visible', timeout: Math.min(timeout, 5000) });
    } catch (error) {
      if (!(await empty.first().isVisible())) throw error;
    }
    const records = await anchors.evaluateAll(
      (links, { expanded, includeHeaders, embeddedBodySelector }) =>
        links.map((link) => {
          const href = link.getAttribute('href');
          const id = href?.slice(6);
          if (!expanded || !href) return { id };
          // 仅读取展开区域的正文。标题栏保留独立字段，供已核实的企业协议判断招聘性质。
          const body = link.parentElement?.querySelector(
            '[class^="expand-area-"] [class^="job-description-"]',
          );
          return {
            id,
            expandedCard: {
              url: new URL(href, link.baseURI).href,
              title: link.querySelector('span[class^="title-"]')?.textContent.trim() ?? null,
              ...(includeHeaders
                ? {
                    headers: Array.from(
                      link.querySelectorAll('[class^="info-"] [class*="Ellipsis-hiddenContent-"]'),
                      (field: { textContent: string }) => field.textContent.trim(),
                    ),
                  }
                : {}),
              location:
                link.querySelector('[class^="info-"] .no-adaptive-tooltip')?.textContent.trim() ??
                null,
              description:
                body && 'innerText' in body && typeof body.innerText === 'string'
                  ? body.innerText
                  : null,
              ...(body?.querySelector(embeddedBodySelector) ? { hasEmbeddedBody: true } : {}),
            },
          };
        }),
      {
        expanded: request.mokaExpandedCards !== undefined,
        includeHeaders: request.mokaExpandedCards === 'headers',
        embeddedBodySelector,
      },
    );
    const pager = page.locator('button[class*="Pagination-is-active-"]');
    const hasPager = (await pager.count()) === 1;
    if (
      (!hasPager && (records.length || number !== 1)) ||
      (hasPager && (await pager.getAttribute('data-page')) !== String(number))
    )
      throw new SourceError(
        'parse_changed',
        'Moka list pagination did not reach the requested page.',
      );
    const next = page.locator('button[class*="Pagination-forward-"]');
    const hasNext = hasPager && (await next.isEnabled({ timeout }));
    const totalMatch = /(?:^|\n)\s*([\d,]+)\s*结果(?:\s|$)/.exec(
      await page.locator('body').innerText(),
    );
    const total = totalMatch?.[1] ? Number(totalMatch[1].replaceAll(',', '')) : null;
    if (records.length === 0 && (!(await empty.first().isVisible()) || hasNext))
      throw new SourceError('parse_changed', 'Moka job list did not confirm an empty result.');
    return {
      pages: [
        {
          page: number,
          url: page.url(),
          records,
          total,
          hasNext,
          capturedAt: Date.now(),
        },
      ],
      coverage: 'complete',
    };
  }
}
