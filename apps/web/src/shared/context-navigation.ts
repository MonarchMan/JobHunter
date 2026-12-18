const internalOrigin = 'http://jobhunter.local';
const businessPath =
  /^\/(?:jobs(?:\/[^/]+)?|tasks|sources|my|profile|applications|interview(?:\/(?:research|experiences)(?:\/[^/]+)?)?|settings|extensions)$/u;

/** 返回地址只接受已知站内业务路由，保留该地址中的查询与锚点。 */
export function safeReturnHref(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.length > 8192)
    return null;
  try {
    const url = new URL(value, internalOrigin);
    return url.origin === internalOrigin &&
      (url.pathname === '/' || businessPath.test(url.pathname))
      ? `${url.pathname}${url.search}${url.hash}`
      : null;
  } catch {
    return null;
  }
}

/** 为业务链接附带经校验的来源地址，保留目标本身的筛选与锚点。 */
export function withReturnHref(href: string, origin: string | null): string {
  const target = safeReturnHref(href);
  const back = safeReturnHref(origin);
  if (!target || !back) return href;
  const url = new URL(target, internalOrigin);
  url.searchParams.set('returnTo', back);
  return `${url.pathname}${url.search}${url.hash}`;
}

/** 精确定位历史任务，独立于默认当天筛选。 */
export function taskDetailHref(id: string): string {
  return `/tasks?${new URLSearchParams({ range: 'all', q: id, task: id })}`;
}

/** 将来源渠道名称转换为职位筛选使用的类别。 */
export function officialJobsHref(
  company: string,
  channel: 'all' | 'intern' | 'campus' | 'social',
  sourceSlug?: string,
): string {
  return `/jobs?${new URLSearchParams({ source: 'official', company, category: channel === 'intern' ? 'internship' : channel, ...(sourceSlug ? { sourceSlug } : {}) })}`;
}

/** 定价页已有模型名称筛选，使用供应商与模型组合定位报价。 */
export function pricingHref(provider: string | undefined, model: string): string {
  return `/tasks?${new URLSearchParams({ tab: 'pricing', priceQuery: [provider, model].filter(Boolean).join(' ') })}`;
}
