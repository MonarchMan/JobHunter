import { fileURLToPath } from 'node:url';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { parseSelection } from './selection.js';
import { runAcceptance } from './run.js';

// 仅显式命令调用；默认 Vitest 项目不会扫描此入口或访问官网。
try {
  const selection = parseSelection(process.argv.slice(2));
  const workspace = { workspaceRoot: fileURLToPath(new URL('../../../../', import.meta.url)) };
  await runAcceptance(createFirstPartySourceComposition(), selection, workspace, console.log);
} catch (error) {
  console.error(error instanceof Error ? error.message : '官网同步验收失败。');
  process.exitCode = 1;
}
