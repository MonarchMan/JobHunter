import type { AdapterRegistry } from '@jobhunter/recruitment/source-contracts';
import { createFirstPartySourceComposition } from './default-runtime.js';

/** 既有调用入口委托行业组合，具体适配器由各公司插件拥有。 */
export function registerFirstPartyAdapters(registry: AdapterRegistry): void {
  const composition = createFirstPartySourceComposition();
  for (const entry of composition.catalog)
    for (const source of entry.sources) {
      if (!composition.registry.keys().includes(source.adapterKey)) continue;
      registry.register(composition.registry.resolve(source.adapterKey, source.config).adapter);
    }
}
