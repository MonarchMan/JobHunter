import {
  firstPartyIndustryPackages,
  type IndustrySourcePackage,
} from '@jobhunter/recruitment/catalog-data';
import { composePluginMedia, type PluginMediaDirectory } from '@jobhunter/recruitment/extensions';
import { browserFixtureIdentity } from './browser-test-isolation.js';
import { pluginMediaUrl } from '@jobhunter/recruitment/contracts/extensions';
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

/** 将逻辑地址转换为带内容哈希的地址，各页面和公司别名复用同一份映射。 */
export async function getPluginImageUrls(
  directory: PluginMediaDirectory,
): Promise<Record<string, string>> {
  const entries = await Promise.all(
    Array.from(directory.files, async ([key, file]) => {
      const url = pluginMediaUrl(key);
      const image = await readPluginImage(file);
      return [url, image ? `${url}?hash=${image.hash}` : url] as const;
    }),
  );
  return Object.fromEntries(entries);
}
