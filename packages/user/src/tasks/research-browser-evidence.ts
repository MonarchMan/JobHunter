import type { ExternalResearchInput } from '../ports/external-research.js';
import { ExternalResearchExecutorError } from '../ports/external-research.js';
import {
  communityResearchBundleSchema,
  normalizePublicResearchUrl,
  type CommunityResearchBundle,
} from '@jobhunter/user/domain';
import {
  startResearchBrowserGateway,
  ResearchBrowserNetworkBudget,
  researchSourceIdentity,
  type ResearchBrowserCollectedPage,
  type ResearchBrowserGateway,
  type ResearchBrowserGatewayOptions,
  type ResearchBrowserLimits,
  type ResearchBrowserTraceEntry,
} from './research-browser-gateway.js';

/** Worker 运行时数据结构或执行契约。 */
export interface BrowserResearchTraceEntry {
  readonly tool: 'search' | 'open' | 'readPage';
  readonly ok: boolean;
  readonly collectionDecision?: 'accepted' | 'rejected';
  readonly finalUrl?: string;
  readonly title?: string;
  readonly retrievedAt?: string;
  readonly bodyText?: string;
}

/** 仅在比较搜索词时折叠字形、大小写与空白，以识别已执行的查询。 */
function queryKey(value: string): string {
  return value.normalize('NFKC').replaceAll(/\s+/gu, ' ').trim().toLowerCase();
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function invalidBrowserEvidence(message: string): ExternalResearchExecutorError {
  return new ExternalResearchExecutorError('permanent', message);
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function normalizedResearchResultSourceUrl(value: string): string {
  try {
    return normalizePublicResearchUrl(value);
  } catch {
    throw invalidBrowserEvidence('Browser research result contains an invalid source URL.');
  }
}

/** 单次网页读取的原文；首遇空白差异时才建立对应到同一正文的 UTF-16 偏移表。 */
interface ReadEvidence {
  readonly text: string;
  index?: { readonly compact: string; readonly offsets: readonly number[] };
}

/** 与 String.indexOf 和 slice 共用 UTF-16 偏移，保留表情等多码元字符的位置。 */
function indexQuoteText(text: string): NonNullable<ReadEvidence['index']> {
  const parts: string[] = [];
  const offsets: number[] = [];
  for (const match of text.matchAll(/\P{White_Space}+/gu)) {
    parts.push(match[0]);
    for (let offset = 0; offset < match[0].length; offset++) offsets.push(match.index + offset);
  }
  return { compact: parts.join(''), offsets };
}

/** 优先逐字命中；只有空白不同时，取同源读取中第一段符合字段长度的连续原文。 */
function recoverQuote(
  quote: string,
  bodies: readonly ReadEvidence[],
  maximumLength: number | null,
): string | null {
  if (bodies.some(({ text }) => text.includes(quote))) return quote;
  const needle = quote.replaceAll(/\p{White_Space}+/gu, '');
  if (!needle) return null;
  for (const body of bodies) {
    const { compact, offsets } = (body.index ??= indexQuoteText(body.text));
    for (let at = compact.indexOf(needle); at >= 0; at = compact.indexOf(needle, at + 1)) {
      const first = offsets[at];
      const last = offsets[at + needle.length - 1];
      if (first === undefined || last === undefined) continue;
      if (maximumLength !== null && last - first + 1 > maximumLength) continue;
      return body.text.slice(first, last + 1);
    }
  }
  return null;
}

const questionFields =
  communityResearchBundleSchema.shape.experiences.element.shape.questions.element.shape;

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
export function finalizeBrowserResearchBundle(
  bundleText: string,
  trace: readonly BrowserResearchTraceEntry[],
): string {
  let value: unknown;
  try {
    value = JSON.parse(bundleText) as unknown;
  } catch {
    throw invalidBrowserEvidence('Browser research result is not valid JSON.');
  }
  const parsed = communityResearchBundleSchema.safeParse(value);
  if (!parsed.success) {
    throw invalidBrowserEvidence('Browser research result does not match the research schema.');
  }

  const verified = verifiedBrowserResearchBundle(parsed.data, trace);
  if (!verified) {
    throw invalidBrowserEvidence(
      'Browser research result has no interview questions backed by this browser trace.',
    );
  }
  return JSON.stringify(verified);
}

/** 仅保留能回溯到本轮网页正文的经历；空结果允许研究用例继续补搜。 */
export function verifiedBrowserResearchBundle(
  bundle: CommunityResearchBundle,
  trace: readonly BrowserResearchTraceEntry[],
): CommunityResearchBundle | null {
  const openedUrls = new Set<string>();
  const bodiesByUrl = new Map<string, ReadEvidence[]>();
  const metadataByUrl = new Map<
    string,
    { readonly title?: string; readonly retrievedAt?: string }
  >();
  for (const entry of trace) {
    if (!entry.ok || !entry.finalUrl) continue;
    let finalUrl: string;
    try {
      finalUrl = normalizePublicResearchUrl(entry.finalUrl);
    } catch {
      throw invalidBrowserEvidence('Browser research trace contains an invalid final URL.');
    }
    if (entry.tool === 'open') openedUrls.add(finalUrl);
    if (
      entry.tool === 'readPage' &&
      entry.collectionDecision !== 'rejected' &&
      entry.bodyText !== undefined
    ) {
      const bodies = bodiesByUrl.get(finalUrl) ?? [];
      bodies.push({ text: entry.bodyText });
      bodiesByUrl.set(finalUrl, bodies);
      metadataByUrl.set(finalUrl, {
        ...(entry.title ? { title: entry.title } : {}),
        ...(entry.retrievedAt ? { retrievedAt: entry.retrievedAt } : {}),
      });
    }
  }

  const sourcesByUrl = new Map<
    string,
    (typeof bundle.sources)[number] & { readonly url: string }
  >();
  let droppedSources = 0;
  for (const source of bundle.sources) {
    let sourceUrl: string;
    try {
      sourceUrl = normalizedResearchResultSourceUrl(source.url);
    } catch {
      droppedSources += 1;
      continue;
    }
    if (!openedUrls.has(sourceUrl) || !bodiesByUrl.has(sourceUrl)) {
      droppedSources += 1;
      continue;
    }
    if (!sourcesByUrl.has(sourceUrl)) {
      const metadata = metadataByUrl.get(sourceUrl);
      sourcesByUrl.set(sourceUrl, {
        ...source,
        url: sourceUrl,
        title: metadata?.title ?? source.title,
        retrievedAt: metadata?.retrievedAt ?? source.retrievedAt,
        publishedAt: null,
      });
    }
  }

  let droppedExperiences = 0;
  let droppedQuestions = 0;
  let strippedAnswers = 0;
  const experiences = bundle.experiences.flatMap((experience) => {
    let sourceUrl: string;
    try {
      sourceUrl = normalizedResearchResultSourceUrl(experience.sourceUrl);
    } catch {
      droppedExperiences += 1;
      droppedQuestions += experience.questions.length;
      return [];
    }
    const source = sourcesByUrl.get(sourceUrl);
    const bodies = bodiesByUrl.get(sourceUrl) ?? [];
    if (!source || bodies.length === 0) {
      droppedExperiences += 1;
      droppedQuestions += experience.questions.length;
      return [];
    }
    const questions = experience.questions.flatMap((question) => {
      // 问题只在本次采集正文中做瞬时核验，最终结果不保留周边证据摘录。
      const text = recoverQuote(question.text, bodies, questionFields.text.maxLength);
      if (text === null) {
        droppedQuestions += 1;
        return [];
      }
      const answerExcerpt =
        question.answerExcerpt === null
          ? null
          : recoverQuote(
              question.answerExcerpt,
              bodies,
              questionFields.answerExcerpt.unwrap().maxLength,
            );
      if (question.answerExcerpt !== null && answerExcerpt === null) strippedAnswers++;
      // 标签由模型生成，只用题干中的术语索引问题，允许英文缩写的大小写差异。
      const normalizedText = text.toLowerCase();
      const topics = question.topics.filter((topic) =>
        normalizedText.includes(topic.toLowerCase()),
      );
      return [{ ...question, text, answerExcerpt, topics }];
    });
    if (questions.length === 0) {
      droppedExperiences += 1;
      return [];
    }
    return [{ ...experience, sourceUrl, questions }];
  });

  if (experiences.length === 0) return null;

  const usedSourceUrls = new Set(experiences.map((experience) => experience.sourceUrl));
  const sources = [...sourcesByUrl.values()].filter((source) => usedSourceUrls.has(source.url));
  droppedSources += sourcesByUrl.size - sources.length;
  const localWarning = `JobHunter 已移除 ${String(droppedSources)} 个未完成读取的来源、${String(droppedExperiences)} 条无可回溯经历和 ${String(droppedQuestions)} 个无可回溯问题，并清空 ${String(strippedAnswers)} 个无法从原文证明的答案摘录。`;
  return {
    ...bundle,
    sources,
    experiences,
    warnings:
      droppedSources || droppedExperiences || droppedQuestions || strippedAnswers
        ? [...bundle.warnings.slice(0, 49), localWarning]
        : bundle.warnings,
  };
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function emptyCollectionError(
  trace: readonly { readonly ok: boolean; readonly errorCode?: string }[],
): ExternalResearchExecutorError {
  const temporaryCodes = new Set(['browser_unavailable', 'cancelled', 'dns_failed', 'http_failed']);
  const temporary =
    trace.length === 0 ||
    trace.some((entry) => !entry.ok && entry.errorCode && temporaryCodes.has(entry.errorCode));
  return new ExternalResearchExecutorError(
    temporary ? 'temporary' : 'permanent',
    'The anonymous research browser found no readable public interview pages.',
  );
}

/** pages 仅含本批新增来源，累计轨迹供配额结算和本次执行内的逐字核验。 */
export interface CollectedBrowserResearchEvidence {
  readonly pages: readonly ResearchBrowserCollectedPage[];
  readonly trace: readonly ResearchBrowserTraceEntry[];
  readonly canSupplement: boolean;
  readonly networkBudget: ResearchBrowserNetworkBudget;
}

/** 按实际读取扣减整次配额；网关保留被质量筛选丢弃的正文字数。 */
function remainingBrowserLimits(
  policy: ExternalResearchInput['browserPolicy'],
  trace: readonly ResearchBrowserTraceEntry[],
): ResearchBrowserLimits {
  const limits = {
    maximumSearches: policy.maximumSearches,
    maximumPages: policy.maximumPages,
    maximumReadCalls: policy.maximumReadCalls,
    maximumTotalCharacters: policy.maximumTotalCharacters,
    maximumPageCharacters: policy.maximumPageCharacters,
    navigationTimeoutMs: policy.navigationTimeoutMs,
  };
  for (const entry of trace) {
    // 这些请求在本轮网关触达上限后立即被拒绝，未占用跨轮的实际配额。
    if (entry.tool === 'search' && entry.errorCode !== 'search_limit') limits.maximumSearches--;
    if (entry.tool === 'open' && entry.errorCode !== 'page_limit') limits.maximumPages--;
    if (entry.tool === 'readPage' && entry.errorCode !== 'read_limit') {
      limits.maximumReadCalls--;
      limits.maximumTotalCharacters -= entry.bodyLength ?? entry.bodyText?.length ?? 0;
    }
  }
  return limits;
}

/** 至少能完成一次搜索、打开与读取时才向模型提供补搜机会。 */
function canCollect(limits: ResearchBrowserLimits): boolean {
  return (
    Math.min(
      limits.maximumSearches,
      limits.maximumPages,
      limits.maximumReadCalls,
      limits.maximumTotalCharacters,
    ) > 0
  );
}

/** 浏览器调用或清理期间都可能发生取消，须以当前信号为准。 */
function assertCollectionActive(signal: AbortSignal): void {
  if (signal.aborted)
    throw new ExternalResearchExecutorError('cancelled', 'Browser research was cancelled.');
}

/** 每轮采集结束时关闭网关；补搜复用首轮证据，配额按整次研究扣减。 */
export async function collectBrowserResearchEvidence(
  input: ExternalResearchInput,
  signal: AbortSignal,
  startBrowserGateway: (
    options: ResearchBrowserGatewayOptions,
  ) => Promise<ResearchBrowserGateway> = startResearchBrowserGateway,
  supplement?: { previous: CollectedBrowserResearchEvidence; query: string },
): Promise<CollectedBrowserResearchEvidence> {
  assertCollectionActive(signal);
  const previous = supplement?.previous;
  const networkBudget =
    previous?.networkBudget ?? new ResearchBrowserNetworkBudget(input.browserPolicy.maximumPages);
  const previousTrace = previous?.trace ?? [];
  const remaining = remainingBrowserLimits(input.browserPolicy, previousTrace);
  const normalizedQuery = supplement && queryKey(supplement.query);
  if (
    previous &&
    (!previous.canSupplement ||
      !canCollect(remaining) ||
      previousTrace.some((entry) => entry.query && queryKey(entry.query) === normalizedQuery))
  ) {
    return { ...previous, pages: [], canSupplement: false };
  }

  // 1、首轮最多预留一次搜索、一个页面与一次正文读取；文本最多留出一页。
  const reserve =
    !previous &&
    Math.min(
      remaining.maximumSearches,
      remaining.maximumPages,
      remaining.maximumReadCalls,
      remaining.maximumTotalCharacters,
    ) >= 2;
  const limits = reserve
    ? {
        ...remaining,
        maximumSearches: remaining.maximumSearches - 1,
        maximumPages: remaining.maximumPages - 1,
        maximumReadCalls: remaining.maximumReadCalls - 1,
        maximumTotalCharacters:
          remaining.maximumTotalCharacters -
          Math.min(
            remaining.maximumPageCharacters,
            Math.floor(remaining.maximumTotalCharacters / 2),
          ),
      }
    : remaining;
  const queries = supplement
    ? [supplement.query]
    : input.collectionPlan.queries.slice(0, limits.maximumSearches);
  const previousSourceUrls = previousTrace.flatMap((entry) =>
    entry.tool === 'open' && entry.ok
      ? [entry.requestedUrl, entry.finalUrl].filter((url) => url !== undefined)
      : [],
  );
  // 2、启动受限网关；启动失败按运行时缺失或临时故障分类。
  let gateway: ResearchBrowserGateway;
  try {
    gateway = await startBrowserGateway({
      networkBudget,
      allowedDomains: input.browserPolicy.allowedDomains,
      blockedDomains: input.browserPolicy.blockedDomains,
      limits,
      signal,
    });
  } catch (error) {
    assertCollectionActive(signal);
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    throw new ExternalResearchExecutorError(
      code === 'ENOENT' || code === 'EACCES' || code === 'EPERM' ? 'invalid_config' : 'temporary',
      code === 'ENOENT'
        ? 'The anonymous research browser runtime is not installed.'
        : 'The anonymous research browser gateway could not start.',
    );
  }

  // 3、首轮按冻结顺序，补搜只追加一个查询；两轮均沿用同一域名与相关性约束。
  let pages: readonly ResearchBrowserCollectedPage[] = [];
  let trace: ReturnType<ResearchBrowserGateway['readTrace']> = [];
  let collectionFailure: unknown = null;
  try {
    pages = await gateway.collectPages(
      queries,
      input.collectionPlan.maximumSources,
      input.collectionPlan.relevanceTerms,
      supplement ? 0 : Math.min(input.collectionPlan.priorityQueryCount, queries.length),
      previousSourceUrls,
    );
    trace = gateway.readTrace();
  } catch (error) {
    collectionFailure = error;
  }
  let cleanupFailure: unknown = null;
  try {
    await gateway.close();
  } catch (error) {
    cleanupFailure = error;
  }
  assertCollectionActive(signal);
  if (collectionFailure !== null) {
    throw new ExternalResearchExecutorError(
      'temporary',
      'The anonymous research browser could not collect public interview pages.',
    );
  }
  if (cleanupFailure !== null) {
    throw new ExternalResearchExecutorError(
      'temporary',
      'The anonymous research browser could not be cleaned up.',
    );
  }
  const combinedTrace = [
    ...previousTrace,
    ...trace.map((entry) => ({ ...entry, sequence: previousTrace.length + entry.sequence })),
  ];
  const canSupplement =
    !supplement &&
    !networkBudget.downloads.exhausted &&
    canCollect(remainingBrowserLimits(input.browserPolicy, combinedTrace));
  if (!pages.length) {
    const error = emptyCollectionError(trace);
    if (error.category === 'temporary' || (!canSupplement && !previous?.pages.length)) throw error;
  }
  const batchPages: ResearchBrowserCollectedPage[] = [];
  const seen = new Set(previous?.pages.map((page) => researchSourceIdentity(page.finalUrl)));
  for (const page of pages) {
    const id = researchSourceIdentity(page.finalUrl);
    if (seen.has(id)) continue;
    seen.add(id);
    batchPages.push(page);
  }
  return {
    trace: combinedTrace,
    pages: batchPages,
    canSupplement,
    networkBudget,
  };
}
