import { setTimeout as delay } from 'node:timers/promises';
import { convert } from 'html-to-text';
import type { Page } from 'playwright';
import { z } from 'zod';
import {
  SourceError,
  type SourcePageCollection,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { groupEntry, projectEntry } from './catalog.js';
import { read51JobProject } from '../../shared/official-portal/coapi-project.js';
import { runBrowserRequest } from '../../shared/browser/collector.js';

const identity = z.object({
  ctmid: z.literal('3770'),
  coid: z.string().regex(/^\d+$/),
  jobid: z.string().regex(/^\d+$/),
  jobname: z.string().trim().min(1),
  coname: z.string().trim().min(1),
});
const list = z.object({
  status: z.literal('1'),
  resultbody: z.object({ totalnum: z.string().regex(/^\d+$/), joblist: z.array(identity) }),
});
const detail = z.object({
  status: z.literal('1'),
  resultbody: identity.extend({
    jobinfo: z.string().min(1),
    jobareaname: z.string(),
    workareaname: z.string(),
    term: z.string(),
    degreefrom: z.string(),
  }),
});

/** 集团「在聘岗位」在 HTML 中提供全部正文，申请页的数字标识可定位原职位。 */
async function readGroup(
  page: Page,
  request: SourcePageCollectionRequest,
): Promise<SourcePageCollection> {
  const jobs = page.locator('li:has(a.apply)');
  await jobs.first().waitFor({ state: 'attached', timeout: request.timeoutMs });
  const records = await jobs.evaluateAll((nodes) =>
    nodes.map((node) => {
      const href = node.querySelector('a.apply')?.getAttribute('href') ?? '';
      return {
        id: /^https:\/\/www\.wanxiang\.com\.cn\/index\.php\/apply\/(\d+)$/.exec(href)?.[1],
        title: node.querySelector('.tit .fl')?.textContent.trim(),
        description: [...node.querySelectorAll('.con h2, .con p')]
          .map((section) => section.textContent.trim())
          .filter(Boolean)
          .join('\n'),
        detailUrl: 'https://www.wanxiang.com.cn/index.php/join',
        applyUrl: href,
        location: '',
        department: '',
        education: '',
        employment: '',
      };
    }),
  );
  return {
    coverage: 'complete',
    pages: [{ page: 1, records, url: request.url, total: records.length, capturedAt: Date.now() }],
  };
}

/** 社招项目启用官网自己的分页与详情方法，按集团专题及该列表返回的实际招聘单位核对。 */
export async function collectWanxiangJobs(
  page: Page,
  request: SourcePageCollectionRequest,
): Promise<SourcePageCollection> {
  if (!(
    (request.sourceKey === 'wanxiang.social' && request.url === groupEntry) ||
    (request.sourceKey === 'wanxiang.social.project' && request.url === projectEntry)
  ))
    throw new SourceError('invalid_config', 'Wanxiang project differs.');
  const signal = AbortSignal.any([
    request.signal,
    AbortSignal.timeout(request.operationTimeoutMs ?? request.timeoutMs),
  ]);
  const close = (): void => {
    void page.close().catch(() => undefined);
  };
  signal.addEventListener('abort', close, { once: true });
  try {
    signal.throwIfAborted();
    const navigation = await runBrowserRequest(request, signal, () =>
      page.goto(request.url, { waitUntil: 'domcontentloaded', timeout: request.timeoutMs }),
    );
    if (!navigation?.ok() || page.url() !== request.url)
      throw new SourceError('access_blocked', 'Wanxiang page access restricted.');
    if (request.url === groupEntry) return await readGroup(page, request);
    await page.waitForFunction(
      () =>
        typeof (globalThis as { coapi?: { getJobList?: unknown } }).coapi?.getJobList ===
        'function',
      undefined,
      { timeout: request.timeoutMs },
    );
    const read = async (input: Parameters<typeof read51JobProject>[0]): Promise<unknown> => {
      await delay(1000, undefined, { signal });
      const result = await runBrowserRequest(
        request,
        signal,
        () => page.evaluate(read51JobProject, input),
        close,
      );
      if (Buffer.byteLength(JSON.stringify(result)) > request.maximumResponseBytes)
        throw new SourceError('parse_changed', 'Wanxiang response exceeds size limit.');
      return result;
    };
    const pages: SourcePageCollection['pages'][number][] = [];
    const seen = new Set<string>();
    let duplicates = 0;
    for (let number = 1; number <= request.maximumPages; number++) {
      const listing = list.parse(
        await read({ ctmid: '3770', pagesize: 500, pagenum: number }),
      ).resultbody;
      const expected = Number(listing.totalnum);
      const records = [];
      for (const summary of listing.joblist) {
        if (request.probe && records.length) break;
        if (seen.has(summary.jobid)) {
          duplicates++;
          continue;
        }
        seen.add(summary.jobid);
        const row = detail.parse(await read(summary.jobid)).resultbody;
        if (
          row.jobid !== summary.jobid ||
          row.coid !== summary.coid ||
          row.coname !== summary.coname ||
          row.jobname !== summary.jobname
        )
          throw new SourceError(
            'parse_changed',
            'Wanxiang project, employer or job identity differs.',
          );
        records.push({
          id: row.jobid,
          title: row.jobname,
          description: convert(row.jobinfo, { wordwrap: false }).trim(),
          location: row.jobareaname || row.workareaname,
          department: row.coname,
          education: row.degreefrom,
          employment: row.term,
          detailUrl: `https://jobs.51job.com/all/${row.jobid}.html`,
        });
      }
      const output = {
        page: number,
        records,
        url: request.url,
        total: expected,
        capturedAt: Date.now(),
      };
      if (request.onPage) await request.onPage(output);
      else pages.push(output);
      if (listing.joblist.length < 500 || request.probe) {
        return {
          pages,
          coverage: 'complete',
          diagnostics: {
            reason: null,
            retryable: false,
            absenceReliable: seen.size === expected && !duplicates,
            expectedCount: expected,
            discoveredCount: seen.size,
            duplicateIds: duplicates,
          },
        };
      }
      if (!records.length) break;
    }
    throw new SourceError('parse_changed', 'Wanxiang list did not reach its final page.');
  } finally {
    signal.removeEventListener('abort', close);
  }
}
