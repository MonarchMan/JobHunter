/** 官网卡片的行数档位与服务端首屏使用的默认列数。 */
export const sourcePageRowOptions = [3, 6, 15, 30] as const;
export const defaultSourceColumns = 3;

/** 新链接携带行数档位，旧链接只携带条数以保留原始页码和偏移。 */
export function officialSourceSearch(page: number, pageSize: number, pageRows?: number): string {
  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (pageRows !== undefined) query.set('pageRows', String(pageRows));
  return query.toString();
}
