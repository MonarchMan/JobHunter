import {
  firstPartyIndustryPackages,
  type IndustrySourcePackage,
} from '@jobhunter/recruitment/catalog-data';
import { composePluginMedia, type PluginMediaDirectory } from '@jobhunter/recruitment/extensions';
import { browserFixtureIdentity } from './browser-test-isolation.js';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

/** 页面、媒体路由及业务容器使用相同的行业包和装配顺序。 */
export async function getWebSourcePackages(): Promise<readonly IndustrySourcePackage[]> {
  return browserFixtureIdentity(process.env)
    ? [
        ...firstPartyIndustryPackages,
        (await import('../../test/fixtures/source-package.js')).browserSourcePackage,
      ]
    : firstPartyIndustryPackages;
}

/** 媒体只依赖本地插件清单，无需打开业务数据库。 */
export function getWebPluginMedia(): Promise<PluginMediaDirectory> {
  return (mediaDirectory ??= getWebSourcePackages().then(composePluginMedia));
}

// 已安装的内置插件在进程启动时确定，多个图片请求共享同一次目录装配。
let mediaDirectory: Promise<PluginMediaDirectory> | undefined;

/** 文件内容与摘要成对保存，响应体和浏览器缓存标识来自同一份字节。 */
interface PluginImage {
  readonly stamp: string;
  readonly hash: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

const images = new Map<string, PluginImage>();

/** 仅读取目录已登记的文件；同一文件未被替换或修改时复用其摘要和内容。 */
export async function readPluginImage(file: string): Promise<PluginImage | null> {
  const root = process.env.JOBHUNTER_WORKSPACE_ROOT ?? process.cwd();
  const filename = path.join(root, 'packages/recruitment/src', file);
  try {
    const info = await stat(filename, { bigint: true });
    const stamp = [info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':');
    const cached = images.get(filename);
    if (cached?.stamp === stamp) return cached;
    const bytes = new Uint8Array(await readFile(filename));
    const image = { bytes, hash: createHash('sha256').update(bytes).digest('hex'), stamp };
    images.set(filename, image);
    return image;
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    images.delete(filename);
    return null;
  }
}

/** 按页面使用的逻辑键核对本地图片，同一批次内共享文件的读取与摘要。 */
export async function getPluginImageHashes(
  directory: PluginMediaDirectory,
  keys: readonly string[],
): Promise<Record<string, string>> {
  // 1、路径只能来自登记目录，缺失的键不访问文件系统。
  const files = new Map<string, Promise<PluginImage | null>>();
  const hashes = new Map<string, string>();
  await Promise.all(
    Array.from(new Set(keys), async (key) => {
      const file = directory.files.get(key);
      if (!file) return;
      const reading = files.get(file) ?? readPluginImage(file);
      files.set(file, reading);
      const image = await reading;
      if (image) hashes.set(key, image.hash);
    }),
  );
  // 2、只传输摘要，前端继续按固定的站内逻辑地址加载图片。
  return Object.fromEntries(hashes);
}
