import { z } from 'zod';

/** 仅解析官网明确采用北京时间的发布日期或本地时间，拒绝自动进位的无效日期。 */
export function parseChinaPublicationTime(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4}-\d{2}-\d{2})(?:[ T]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?)?$/u.exec(
    value.trim(),
  );
  if (!match) return null;
  const [, date = '', hour = '00', minute = '00', second = '00'] = match;
  const local = new Date(`${date}T${hour}:${minute}:${second}Z`);
  if (!Number.isFinite(local.getTime()) || local.toISOString().slice(0, 10) !== date) return null;
  const timestamp = local.getTime() - 8 * 60 * 60 * 1000;
  return timestamp >= 0 ? timestamp : null;
}

const zonedTime = z.iso.datetime({ offset: true });

/** 招聘门户明确标注时区时保留原偏移；无时区的国内站点使用北京时间。 */
export function parsePublicationTime(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const input = value.trim();
  if (!/(?:Z|[+-]\d{2}:\d{2})$/u.test(input)) return parseChinaPublicationTime(input);
  if (!zonedTime.safeParse(input).success) return null;
  const timestamp = Date.parse(input);
  return Number.isSafeInteger(timestamp) && timestamp >= 0 ? timestamp : null;
}
