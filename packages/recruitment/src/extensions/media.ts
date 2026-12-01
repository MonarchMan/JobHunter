import { pluginMediaUrl, type ExtensionPresentation } from '../contracts/extensions.js';
import { platformDefinitions, platformProviderKeys } from '../platform/contracts/catalog.js';
import type { IndustrySourcePackage } from '../sources/catalog/industry-package.js';

/** 媒体键指向招聘模块 src 下的文件，公司名称索引可直接传给 Web 客户端。 */
export interface PluginMediaDirectory {
  readonly files: ReadonlyMap<string, string>;
  readonly companyLogos: Readonly<Record<string, string>>;
}

/** 文件路径只来自已装配的本地插件清单。 */
export function composePluginMedia(
  packages: readonly IndustrySourcePackage[],
): PluginMediaDirectory {
  const files = new Map<string, string>();
  /** 只接纳插件自身目录内的图片文件名，按逻辑键保留第一个声明。 */
  function register(
    directory: string,
    pluginKey: string,
    presentation?: ExtensionPresentation,
  ): void {
    if (!presentation?.media) return;
    if (!/^[a-z0-9][a-z0-9._-]*$/u.test(pluginKey))
      throw new Error(`Invalid plugin key: ${pluginKey}`);
    for (const [key, file] of Object.entries(presentation.media)) {
      if (
        !/^(?:platform|industry|company)\.[a-z0-9][a-z0-9._-]*$/u.test(key) ||
        !/^[a-z0-9][a-z0-9._-]*\.(?:png|jpg|jpeg|svg|ico|webp)$/iu.test(file)
      )
        throw new Error(`Invalid plugin media: ${key}`);
      if (!files.has(key)) files.set(key, `${directory}/${pluginKey}/media/${file}`);
    }
  }
  // 1、按实际装配顺序逐个登记媒体，后续插件只能补充未出现的资源。
  for (const key of platformProviderKeys)
    register('platform/contracts/providers', key, platformDefinitions[key].extension);
  for (const pack of packages) register('sources/catalog/industries', pack.key, pack.extension);

  // 2、公司名称与别名共享同一个稳定键，即使资源来自另一行业也能找到。
  const companies = new Map<string, string>();
  for (const pack of packages) {
    for (const member of pack.companies) {
      const company = member.catalog[0]?.company;
      const key = `company.${member.key}`;
      if (!company || !files.has(key)) continue;
      for (const name of [company.name, ...company.aliases])
        if (!companies.has(name)) companies.set(name, pluginMediaUrl(key));
    }
  }
  return { files, companyLogos: Object.fromEntries(companies) };
}
