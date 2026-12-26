import { setTimeout as delay } from 'node:timers/promises';
import type { Page } from 'playwright';
import { z } from 'zod';
import { read51JobProject } from '../../shared/official-portal/coapi-project.js';
import { runBrowserRequest } from '../../shared/browser/collector.js';
import {
  SourceError,
  isSourceError,
  type SourcePageCollection,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';

const project = '8893084';
const identity = z.object({
  ctmid: z.literal(project),
  coid: z.literal('9882581'),
  jobid: z.string().regex(/^\d+$/),
  poscode: z.string().regex(/^\d*$/),
});
const listings = z.object({
  status: z.literal('1'),
  resultbody: z.object({ totalnum: z.string().regex(/^\d+$/), joblist: z.array(identity) }),
});
const detail = z.object({
  status: z.literal('1'),
  resultbody: identity.extend({
    jobinfo: z.string().trim().min(1),
    jobname: z.string(),
    coname: z.string(),
    workareaname: z.string(),
    degreefrom: z.string(),
    term: z.string(),
  }),
});

/** 项目没有页码，按整个项目取一次列表，再逐个展开官网正文；校验返回的项目、职位与分栏。 */
export async function collectCxtcCampus(
  page: Page,
  request: SourcePageCollectionRequest,
): Promise<SourcePageCollection> {
  const entry = 'https://campus.51job.com/cxtc2027/job.html';
  if (
    request.sourceKey !== 'cxtc.campus' ||
    request.url !== entry ||
    request.listEndpointPath !== '/job_list.php'
  )
    throw new SourceError('invalid_config', 'XTC campus project differs.');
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
    await runBrowserRequest(request, signal, () =>
      page.goto(entry, { waitUntil: 'domcontentloaded', timeout: request.timeoutMs }),
    );
    if (page.url() !== entry)
      throw new SourceError('access_blocked', 'XTC campus left its official project.');
    await page.waitForFunction(
      () =>
        typeof (globalThis as { coapi?: { getJobList?: unknown } }).coapi?.getJobList ===
        'function',
      undefined,
      { timeout: request.timeoutMs },
    );
    /** 逐次限流；官网回调未触发时必须终止本条请求。 */
    const read = async (id: string | null): Promise<unknown> => {
      await delay(1000, undefined, { signal });
      const result = await runBrowserRequest(
        request,
        signal,
        () => page.evaluate(read51JobProject, id ?? { ctmid: project }),
        close,
      );
      if (Buffer.byteLength(JSON.stringify(result)) > request.maximumResponseBytes)
        throw new SourceError('parse_changed', 'XTC response exceeds size limit.');
      return result;
    };
    // 1、读取网页已发布的分栏标签。未分栏的职位仍由项目和招聘单位确认归属。
    const divisions: { code: string; name: string }[] = [];
    const groups = page.locator('.kind-list .item');
    await groups.first().waitFor({ timeout: request.timeoutMs });
    for (let group = 0; group < (await groups.count()); group++) {
      if (group > 0) {
        await delay(1000, undefined, { signal });
        await runBrowserRequest(request, signal, () => groups.nth(group).click());
      }
      const section = await page.locator('.clist .iem').evaluateAll((nodes) =>
        nodes.map((node) => ({
          code: node.getAttribute('rel') ?? '',
          name: node.textContent.trim(),
        })),
      );
      if (!section.length)
        throw new SourceError('parse_changed', 'XTC employer navigation changed.');
      for (const division of section)
        if (division.code)
          divisions.push(
            z.object({ code: z.string().regex(/^\d+$/), name: z.string().min(1) }).parse(division),
          );
    }
    if (!divisions.length || new Set(divisions.map((d) => d.code)).size !== divisions.length)
      throw new SourceError('parse_changed', 'XTC employer identity differs.');
    const publicDivisions = new Map(divisions.map((d) => [d.code, d.name]));
    const list = listings.parse(await read(null)).resultbody;
    const total = Number(list.totalnum);
    const ids = new Set<string>();
    const rows = [];
    // 2、分类编号同时决定官网展开列表的链接，严禁串入其他主体或专题的职位。
    for (const summary of list.joblist) {
      if (request.probe && rows.length) break;
      if (ids.has(summary.jobid)) continue;
      ids.add(summary.jobid);
      const division = publicDivisions.get(summary.poscode);
      const row = detail.parse(await read(summary.jobid)).resultbody;
      if (summary.jobid !== row.jobid || summary.poscode !== row.poscode)
        throw new SourceError('parse_changed', 'XTC job detail identity differs.');
      rows.push({ ...row, divisionName: division ?? null });
    }
    return {
      coverage: 'complete',
      pages: [{ page: 1, url: entry, records: rows, total, capturedAt: Date.now() }],
      diagnostics: {
        reason: null,
        retryable: false,
        absenceReliable: ids.size === total && ids.size === list.joblist.length,
        expectedCount: total,
        discoveredCount: rows.length,
        duplicateIds: list.joblist.length - ids.size,
      },
    };
  } catch (error) {
    if (isSourceError(error)) throw error;
    if (error instanceof z.ZodError)
      throw new SourceError(
        'parse_changed',
        `XTC campus field differs: ${error.issues[0]?.path.join('.') ?? 'response'}`,
        { cause: error },
      );
    throw new SourceError(
      'temporary',
      `XTC campus collection failed: ${error instanceof Error ? error.name : 'unknown error'}`,
      { cause: error },
    );
  } finally {
    signal.removeEventListener('abort', close);
  }
}
