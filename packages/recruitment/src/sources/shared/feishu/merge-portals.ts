import type { JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import { mergeOfficialPortals } from '../merge-portals.js';
import type { ScriptedConfig } from '../scripted/schemas.js';

/** 飞书列表和详情位于同一入口路径，按路径选择对应的招聘性质映射。 */
export function mergeFeishuPortals(
  primary: [string, JobSourceAdapter<ScriptedConfig, never>],
  secondary: [string, JobSourceAdapter<ScriptedConfig, never>],
): JobSourceAdapter<ScriptedConfig, never> {
  const owns = (adapter: JobSourceAdapter<ScriptedConfig, never>) => {
    const prefix = adapter.metadata.canonicalEntryUrl.replace(/\/list\/?$/u, '/');
    return (url: string): boolean => url.startsWith(prefix);
  };
  return mergeOfficialPortals([...primary, owns(primary[1])], [...secondary, owns(secondary[1])]);
}
