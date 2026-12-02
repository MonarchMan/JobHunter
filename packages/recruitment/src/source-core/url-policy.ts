import { SourceError } from './errors.js';

const REMOVED_QUERY_KEYS = new Set([
  'fbclid',
  'gclid',
  'jsessionid',
  'sessionid',
  'session_id',
  'sid',
  'spm',
]);

/** 规范化官方主机白名单。 */
function normalizedHosts(allowedHosts: readonly string[]): ReadonlySet<string> {
  const hosts = allowedHosts.map((host) => host.trim().toLowerCase()).filter(Boolean);
  if (hosts.length === 0) {
    throw new SourceError('invalid_config', 'At least one official host must be configured.');
  }
  return new Set(hosts);
}

/** 校验招聘地址使用 HTTP 或 HTTPS，且属于官方主机、不含认证信息。 */
export function validateOfficialUrl(value: string, allowedHosts: readonly string[]): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch (error) {
    throw new SourceError('parse_changed', 'Source returned an invalid URL.', { cause: error });
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new SourceError('parse_changed', 'Official job URLs must use unauthenticated HTTP(S).');
  }
  if (!normalizedHosts(allowedHosts).has(url.hostname.toLowerCase())) {
    throw new SourceError('parse_changed', 'Source returned a URL outside official hosts.');
  }
  return url;
}

/** 清理会话/跟踪参数并生成稳定官方 URL。 */
export function canonicalizeOfficialUrl(value: string, allowedHosts: readonly string[]): string {
  const url = validateOfficialUrl(value, allowedHosts);
  const hashRoute = url.hash.startsWith('#/') ? url.hash : '';
  url.hash = '';
  url.pathname = url.pathname.replaceAll(/;jsessionid=[^/?#;]*/gi, '');
  for (const key of [...url.searchParams.keys()]) {
    const normalized = key.toLowerCase();
    if (normalized.startsWith('utm_') || REMOVED_QUERY_KEYS.has(normalized)) {
      url.searchParams.delete(key);
    }
  }
  url.searchParams.sort();
  if (hashRoute) {
    const [pathname = '', query = ''] = hashRoute.slice(1).split('?', 2);
    // 部分官网以整段 Base64 编码路由参数；将其当 key=value 会破坏 +、/ 和尾部填充。
    // 仅保留无字段分隔符的长编码段，普通路由参数仍走下方跟踪参数清理。
    if (/^[A-Za-z0-9+/]{16,}={0,2}$/.test(query)) {
      url.hash = `${pathname}?${query}`;
      return url.toString();
    }
    const parameters = new URLSearchParams(query);
    for (const key of [...parameters.keys()]) {
      const normalized = key.toLowerCase();
      if (normalized.startsWith('utm_') || REMOVED_QUERY_KEYS.has(normalized)) {
        parameters.delete(key);
      }
    }
    parameters.sort();
    url.hash = `${pathname}${parameters.size > 0 ? `?${parameters.toString()}` : ''}`;
  }
  return url.toString();
}
