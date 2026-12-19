import type { AdapterRegistry } from '@jobhunter/recruitment/source-contracts';
import { createFirstPartySourceComposition } from './default-runtime.js';

/** 既有调用入口复用行业组合结果，每个物理来源只注册一次。 */
export function registerFirstPartyAdapters(registry: AdapterRegistry): void {
  const composition = createFirstPartySourceComposition();
  const registered = new Set(composition.registry.keys());
  for (const entry of composition.catalog)
    for (const source of entry.sources) {
      if (!registered.has(source.adapterKey)) continue;
      registry.register(composition.registry.resolve(source.adapterKey, source.config).adapter);
    }
}
