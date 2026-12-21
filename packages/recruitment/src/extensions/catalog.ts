import {
  platformDefinitions,
  platformProviderKeys,
  type PlatformProviderKey,
} from '../platform/contracts/catalog.js';
import type { IndustrySourcePackage } from '../sources/catalog/industry-package.js';
import { pluginMediaUrl, type IndustrySourceVisibility } from '../contracts/extensions.js';
import { composePluginMedia } from './media.js';
import { parseId, type CompanyId } from '@jobhunter/common/domain';
import { composeJobDirections } from '../domain/job/directions.js';

export { composePluginMedia, type PluginMediaDirectory } from './media.js';

/** 已装配扩展的详情投影，属性与正文由同一插件定义提供。 */
export interface ExtensionItem {
  readonly id: string;
  readonly version: string;
  readonly name: string;
  readonly kind: 'platform' | 'industry';
  readonly presentation: {
    readonly description: string;
    readonly icon?: { readonly asset: string };
  };
  readonly values: readonly string[];
  readonly enabled: boolean;
  readonly stopping: boolean;
}

/** 每次禁用递增代次，使旧连接在重新启用后依然失效。 */
export interface Activation {
  readonly enabled: boolean;
  readonly epoch: number;
}

/** 招聘扩展的配置端口，写入与相关调度对账共同提交。 */
export interface ExtensionPreferences {
  states(): Readonly<Record<string, Activation>>;
  set(id: string, enabled: boolean, reconcile: () => void, enabledByDefault: boolean): void;
  draining(id: string, sourceIds: readonly string[]): boolean;
}

/** 仅枚举当前宿主的纯目录；按渠道和物理来源的稳定身份记录多行业归属。 */
export class ExtensionService {
  readonly #items: Omit<ExtensionItem, 'enabled' | 'stopping'>[];
  readonly #owners = new Map<string, Set<string>>();
  readonly #channelOwners = new Map<string, Set<string>>();
  readonly #companyOwners = new Map<string, Set<string>>();
  readonly #defaultOff = new Set<string>();
  public constructor(
    private readonly preferences: ExtensionPreferences,
    private readonly packages: readonly IndustrySourcePackage[],
  ) {
    const { files } = composePluginMedia(packages);
    /** 页面只接收解析后的公开地址，文件名和资源归属留在插件目录中。 */
    function presentation(id: string, description: string): ExtensionItem['presentation'] {
      return files.has(id) ? { description, icon: { asset: pluginMediaUrl(id) } } : { description };
    }
    this.#items = platformProviderKeys.map((key) => {
      const platform = platformDefinitions[key];
      const id = 'platform.' + key;
      return {
        id,
        version: platform.version,
        kind: 'platform' as const,
        name: platform.label,
        values: platform.modes.map((mode) => (mode === 'browser' ? '网页' : 'HTTP')),
        presentation: presentation(id, platform.extension.description),
      };
    });
    for (const pack of packages) {
      const id = 'industry.' + pack.key;
      if (pack.enabledByDefault === false) this.#defaultOff.add(id);
      const companies = pack.companies.flatMap((member) => {
        const companyId = member.catalog[0]?.company.id;
        // 1、职位列表按公司归属判断；共享公司只要还有一个启用行业就保持可见。
        if (companyId) this.#addOwner(this.#companyOwners, companyId, id);
        for (const channel of member.catalog) {
          // 即使渠道尚无可执行来源，也按其所属行业决定是否展示。
          this.#addOwner(this.#channelOwners, channel.channel.id, id);
          for (const source of channel.sources) {
            this.#addOwner(this.#owners, source.id, id);
          }
        }
        return member.catalog[0]?.company.name ?? [];
      });
      this.#items.push({
        id,
        name: pack.industry,
        version: pack.version,
        kind: 'industry',
        values: companies,
        presentation: presentation(id, pack.extension?.description ?? ''),
      });
    }
  }

  /** 1、同一份快照计算每个物理来源，尚有启用所有者的来源继续工作。 */
  public blockedSources(states = this.preferences.states()): ReadonlySet<string> {
    return this.#blocked(this.#owners, states);
  }

  /** 从同一份偏好快照计算官网列表应隐藏的渠道与物理来源。 */
  public sourceVisibility(): IndustrySourceVisibility {
    const states = this.preferences.states();
    return {
      blockedSources: this.blockedSources(states),
      blockedChannels: this.#blocked(this.#channelOwners, states),
      blockedCompanies: this.#blocked(this.#companyOwners, states),
    };
  }

  /** 官网职位查询只放行仍有启用行业归属的公司，平台职位不调用此条件。 */
  public enabledCompanyIds(): readonly CompanyId[] {
    const states = this.preferences.states();
    const blocked = this.#blocked(this.#companyOwners, states);
    return [...this.#companyOwners.keys()]
      .filter((id) => !blocked.has(id))
      .map((id) => parseId(id, 'Company'));
  }

  /** 官网职位类别取启用行业方向并集，组合函数负责公共方向、去重和稳定顺序。 */
  public enabledJobSubfamilies(): readonly string[] {
    const states = this.preferences.states();
    const enabled = this.packages.filter((pack) => this.#enabled(`industry.${pack.key}`, states));
    // 没有启用行业时官网职位和公司均为空，不能回退到公共方向全集。
    if (!enabled.length) return [];
    return composeJobDirections(enabled).map((direction) => direction.name);
  }

  /** 行业筛选只限定候选公司，命中任一已启用归属即可，不改变公司的其他可见渠道。 */
  public sourceIndustryFilter(keys: readonly string[]): {
    industries: { key: string; name: string; enabled: boolean }[];
    channelIds: string[] | undefined;
  } {
    const states = this.preferences.states();
    const selected = new Set<string>();
    const industries = this.#items
      .filter((item) => item.kind === 'industry')
      .map(({ id, name }) => {
        const key = id.slice('industry.'.length);
        const enabled = this.#enabled(id, states);
        if (enabled && keys.includes(key)) selected.add(id);
        return { key, name, enabled };
      });
    // 未筛选与指定的行业全部失效需要区分，后者不能回退到完整目录。
    if (!keys.length) return { industries, channelIds: undefined };
    const channelIds: string[] = [];
    for (const [channelId, owners] of this.#channelOwners) {
      if ([...owners].some((id) => selected.has(id))) channelIds.push(channelId);
    }
    return { industries, channelIds };
  }

  /** 按清单顺序列出已启用的平台，不读取采集任务或连接状态。 */
  public enabledPlatforms(): readonly PlatformProviderKey[] {
    const states = this.preferences.states();
    return platformProviderKeys.filter((key) => this.#enabled(`platform.${key}`, states));
  }

  /** 2、仅为已禁用项检查尚未完成的任务或专用连接。 */
  public list(): ExtensionItem[] {
    const states = this.preferences.states();
    const blocked = this.blockedSources(states);
    return this.#items.map((item) => {
      const enabled = this.#enabled(item.id, states);
      const stopping =
        !enabled &&
        this.preferences.draining(
          item.id,
          [...blocked].filter((source) => this.#owners.get(source)?.has(item.id)),
        );
      return { ...item, enabled, stopping };
    });
  }

  /** 3、只接受本宿主已安装的插件，重试相同目标值不会再次撤销连接。 */
  public set(id: string, enabled: boolean, reconcile: () => void): void {
    if (!this.#items.some((item) => item.id === id)) throw new TypeError('扩展不存在。');
    this.preferences.set(id, enabled, reconcile, !this.#defaultOff.has(id));
  }

  /** 为同一稳定条目累积声明它的行业，保留多重归属。 */
  #addOwner(index: Map<string, Set<string>>, key: string, industryId: string): void {
    const owners = index.get(key) ?? new Set<string>();
    owners.add(industryId);
    index.set(key, owners);
  }

  /** 只有全部归属停用时才将条目视为阻塞。 */
  #blocked(
    index: ReadonlyMap<string, ReadonlySet<string>>,
    states: Readonly<Record<string, Activation>>,
  ): ReadonlySet<string> {
    const blocked = new Set<string>();
    for (const [key, owners] of index)
      if ([...owners].every((id) => !this.#enabled(id, states))) blocked.add(key);
    return blocked;
  }

  /** 用户偏好优先，未设置时按所属插件清单计算。 */
  #enabled(id: string, states: Readonly<Record<string, Activation>>): boolean {
    return states[id]?.enabled ?? !this.#defaultOff.has(id);
  }
}
