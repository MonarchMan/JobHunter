import type { SearchParameterSource } from '../server/job-query.js';
/** 生成指定页码并保留当前筛选条件的链接。 */
export function pageHref(
  source: SearchParameterSource,
  pageParameter: string,
  page: number,
): string {
  const parameters = new URLSearchParams();
  for (const [key, raw] of Object.entries(source)) {
    const value = typeof raw === 'string' || raw === undefined ? raw : raw[0];
    if (value && key !== 'cursor' && key !== pageParameter) parameters.set(key, value);
  }
  if (page > 1) parameters.set(pageParameter, String(page));
  const query = parameters.toString();
  return query ? `?${query}` : '';
}
