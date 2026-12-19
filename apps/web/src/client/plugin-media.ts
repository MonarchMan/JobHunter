import { pluginMediaUrl } from '@jobhunter/recruitment/contracts/presentation';
import { pluginMediaBatchSize, pluginMediaHashKey } from '../shared/plugin-media.js';

/** 同一屏上的组件共享正在进行的查询，已完成的查询不得阻止新组件复核文件。 */
interface ImageLookup {
  readonly key: string;
  readonly listeners: Set<(url: string) => void>;
  loading: boolean;
}

const visible = new Map<string, ImageLookup>();
const pending = new Set<string>();

/** 只处理清单中的逻辑地址，带摘要的地址与普通静态资源不参与查询。 */
export function pluginImageKey(src: string): string | undefined {
  return /^\/plugin-media\/((?:platform|industry|company)\.[a-z0-9][a-z0-9._-]*)$/u.exec(src)?.[1];
}

/** 一批可见图片只发起一次查询，失败时沿用原逻辑地址及组件已有的加载失败处理。 */
async function resolveImages(batch: readonly ImageLookup[]): Promise<void> {
  const query = new URLSearchParams();
  for (const { key } of batch) query.append('key', key);
  let hashes: unknown;
  try {
    const response = await fetch(`${pluginMediaUrl(pluginMediaHashKey)}?${query.toString()}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) hashes = await response.json();
  } catch {
    // 摘要查询失败不轮询，图片仍可经 ETag 校验。
  }
  for (const lookup of batch) {
    // 重新进入同一页面也会建立新订阅，旧请求不可覆盖新页面的结果。
    if (visible.get(lookup.key) !== lookup) continue;
    const hash: unknown =
      hashes && typeof hashes === 'object' && Object.hasOwn(hashes, lookup.key)
        ? (hashes as Record<string, unknown>)[lookup.key]
        : undefined;
    const url = pluginMediaUrl(lookup.key);
    const resolved =
      typeof hash === 'string' && /^[a-f0-9]{64}$/u.test(hash) ? `${url}?hash=${hash}` : url;
    lookup.loading = false;
    for (const listener of lookup.listeners) listener(resolved);
  }
}

/** 在同一轮渲染的副作用结束后去重，已卸载的组件不会触发请求。 */
function flushImages(): void {
  const batch = Array.from(pending).flatMap((key) => visible.get(key) ?? []);
  pending.clear();
  for (let index = 0; index < batch.length; index += pluginMediaBatchSize) {
    void resolveImages(batch.slice(index, index + pluginMediaBatchSize));
  }
}

/** 订阅可见图片的最终地址；卸载、隐藏或切换公司时释放旧键。 */
export function subscribePluginImage(key: string, update: (url: string) => void): () => void {
  let lookup = visible.get(key);
  if (!lookup) {
    lookup = { key, listeners: new Set(), loading: false };
    visible.set(key, lookup);
  }
  lookup.listeners.add(update);
  // 跨页面常驻的图片仍在订阅时，新页面也需取得最新摘要，同时更新旧图片。
  if (!lookup.loading) {
    lookup.loading = true;
    if (!pending.size) queueMicrotask(flushImages);
    pending.add(key);
  }
  return () => {
    lookup.listeners.delete(update);
    if (!lookup.listeners.size && visible.get(key) === lookup) visible.delete(key);
  };
}
