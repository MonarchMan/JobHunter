/** 服务端分页和本地分页使用同一组公开选项。 */
export const pageSizes = [10, 20, 50, 100] as const;

/** 外部 URL 中的非法数量回退到当前表的默认值。 */
export function parsePageSize(raw: string | null | undefined, fallback: 10 | 20 = 20): number {
  const value = Number(raw);
  return pageSizes.find((size) => size === value) ?? fallback;
}
