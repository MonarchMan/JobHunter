/** 人工查看的招聘活动，expiresAt 表示停止展示的时刻。 */
export interface ChannelLink {
  label: string;
  url: string;
  expiresAt: string;
}

/** 同一渠道按活动键替换链接，不同届别或批次可并存。 */
export type ChannelLinks = Readonly<Record<string, ChannelLink>>;

/** 只接受带时区的 ISO 时间，并排除会被 Date 自动进位的无效日期。 */
function isExpiration(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const match =
    /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.exec(
      value,
    );
  if (!match?.[1]) return false;
  const day = new Date(match[1] + 'T00:00:00Z');
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === match[1];
}

/** 目录组合和 Web 协议共用活动链接约束，拒绝未知字段及含凭据的地址。 */
export function isChannelLink(value: unknown): value is ChannelLink {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const link = value as Record<string, unknown>;
  if (
    Object.keys(link).some((key) => !['label', 'url', 'expiresAt'].includes(key)) ||
    typeof link.label !== 'string' ||
    !link.label.trim() ||
    typeof link.url !== 'string' ||
    !isExpiration(link.expiresAt)
  )
    return false;
  const url = URL.parse(link.url);
  return !!url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
}
