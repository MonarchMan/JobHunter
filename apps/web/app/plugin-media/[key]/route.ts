import path from 'node:path';
import {
  getPluginImageHashes,
  getWebPluginMedia,
  readPluginImage,
} from '../../../src/server/plugin-media.js';
import { pluginMediaBatchSize, pluginMediaHashKey } from '../../../src/shared/plugin-media.js';

const contentTypes: Readonly<Record<string, string>> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

/** 仅返回媒体目录已登记的本地文件；请求参数只用于查表。 */
export async function GET(
  request: Request,
  context: { params: Promise<{ key: string }> },
): Promise<Response> {
  const { key } = await context.params;
  const directory = await getWebPluginMedia();
  const query = new URL(request.url).searchParams;
  if (key === pluginMediaHashKey) {
    // 摘要查询不复用浏览器响应，重新打开页面时必须能发现文件替换、删除和恢复。
    const keys = query.getAll('key');
    const headers = { 'Cache-Control': 'no-store' };
    if (keys.length > pluginMediaBatchSize) return new Response(null, { status: 400, headers });
    return Response.json(await getPluginImageHashes(directory, keys), { headers });
  }
  const file = directory.files.get(key);
  const image = file ? await readPluginImage(file) : null;
  const hash = query.get('hash');
  // 只有与响应字节匹配的地址才能长期缓存；旧哈希绝不能缓存新图片。
  if (!file || !image || (hash !== null && hash !== image.hash))
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const tag = `"${image.hash}"`;
  const cacheHeaders = {
    'Cache-Control': hash === null ? 'private, no-cache' : 'private, max-age=31536000, immutable',
    ETag: `W/${tag}`,
  };
  const matches = request.headers
    .get('if-none-match')
    ?.split(',')
    .some((entry) => {
      const candidate = entry.trim();
      return candidate === '*' || candidate.replace(/^W\//u, '') === tag;
    });
  if (matches) return new Response(null, { status: 304, headers: cacheHeaders });
  return new Response(image.bytes, {
    headers: {
      ...cacheHeaders,
      'Content-Type': contentTypes[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
