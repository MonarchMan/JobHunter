import { pageSizes } from './page-size.js';

/** 官网卡片的行数档位与服务端首屏使用的默认列数。 */
export const sourcePageRowOptions = [3, 6, 15, 30] as const;
export const defaultSourceColumns = 3;
export const sourceSearchMaxLength = 100;

/** 首屏、客户端和列表接口共用 URL 解析，兼容旧条数链接。 */
export function readOfficialSourceParameters(query: Pick<URLSearchParams, 'get'>): {
  pageNumber: number;
  pageSize: number;
  pageRows: number;
  keyword: string;
  industryKeys: readonly string[];
  legacySize: boolean;
  search: string;
} {
  const requestedPage = Number(query.get('page') ?? '1');
  const pageNumber = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const keyword = query.get('q')?.trim().slice(0, sourceSearchMaxLength) ?? '';
  const industryKeys = [
    ...new Set(
      (query.get('industry') ?? '')
        .split(',')
        .map((key) => key.trim())
        .filter(Boolean),
    ),
  ];
  const requestedSize = Number(query.get('pageSize'));
  const requestedRows = query.get('pageRows');
  const gridRows = sourcePageRowOptions.find((rows) => rows === Number(requestedRows));
  // 旧条数链接保留原偏移，待浏览器测得实际列数后再按对应档位换算。
  const legacyIndex =
    requestedRows === null ? pageSizes.findIndex((size) => size === requestedSize) : -1;
  const pageRows = gridRows ?? sourcePageRowOptions[legacyIndex] ?? sourcePageRowOptions[0];
  const columns = requestedSize / pageRows;
  const validGrid =
    gridRows !== undefined && Number.isInteger(columns) && columns > 0 && columns <= 100;
  const legacySize = legacyIndex >= 0;
  const pageSize = validGrid || legacySize ? requestedSize : defaultSourceColumns * pageRows;
  return {
    pageNumber,
    pageRows,
    pageSize,
    keyword,
    industryKeys,
    legacySize,
    search: officialSourceSearch(
      pageNumber,
      pageSize,
      legacySize ? undefined : pageRows,
      keyword,
      industryKeys,
    ),
  };
}

/** 新链接携带行数档位，旧链接只携带条数以保留原始页码和偏移。 */
export function officialSourceSearch(
  page: number,
  pageSize: number,
  pageRows?: number,
  keyword = '',
  industryKeys: readonly string[] = [],
): string {
  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (pageRows !== undefined) query.set('pageRows', String(pageRows));
  // 同一组行业按不同顺序选择时复用同一份列表快照。
  if (industryKeys.length) query.set('industry', industryKeys.toSorted().join(','));
  if (keyword) query.set('q', keyword);
  return query.toString();
}
