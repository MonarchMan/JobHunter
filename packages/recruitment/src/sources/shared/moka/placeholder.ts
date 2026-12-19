/** 仅识别整段占位词或纯数字。正文包含设备编号、人数或年份时仍须原样保留。 */
export function isMokaPlaceholder(text: string): boolean {
  const value = text.trim();
  return value === '暂无' || value === '新增' || /^\d+$/u.test(value);
}
