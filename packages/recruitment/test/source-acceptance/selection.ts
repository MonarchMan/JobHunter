import { parseArgs } from 'node:util';
import { physicalSourceCatalog } from '../../src/sources/catalog/industry-package.js';
import type { SourceComposition } from '../../src/sources/catalog/runtime.js';
import type { FirstPartySourceSeed } from '../../src/sources/catalog/types.js';

/** 每条物理来源只启用一个实际持有它的行业，保留正式目录的身份和配置。 */
export interface AcceptanceTarget extends FirstPartySourceSeed {
  readonly industry: string;
  readonly protocol: string;
}

const dimensions = ['industry', 'company', 'protocol', 'source'] as const;

/** 同一维度取并集，空数组表示该维度不限。轮数表示每个来源完整执行的次数。 */
type Selection = Readonly<Record<(typeof dimensions)[number], readonly string[]>> & {
  readonly rounds: number;
};

/** 命令行和直接调用验收函数均须划定范围，不允许空选项触发全量联网。 */
function assertSelection(selection: Selection): void {
  if (!dimensions.some((key) => selection[key].length))
    throw new TypeError('须指定 --industry、--company、--protocol 或 --source');
  if (!Number.isSafeInteger(selection.rounds) || selection.rounds < 1)
    throw new TypeError('--rounds 必须为正安全整数');
}

/** 拒绝空值和重复选项，避免参数拼写错误使真实采集范围扩大。 */
export function parseSelection(args: string[]): Selection {
  // 1、仅兼容包管理器传递的前导分隔符，禁止位置参数或重复覆盖已有选项。
  const { values, tokens } = parseArgs({
    args: args[0] === '--' ? args.slice(1) : args,
    strict: true,
    allowPositionals: false,
    tokens: true,
    options: {
      industry: { type: 'string' },
      company: { type: 'string' },
      protocol: { type: 'string' },
      source: { type: 'string' },
      rounds: { type: 'string' },
    },
  });
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== 'option') throw new TypeError('验收参数只能使用命名选项');
    if (seen.has(token.name)) throw new TypeError(`重复选项 --${token.name}，请使用逗号分隔`);
    seen.add(token.name);
  }
  // 2、严格按十进制正整数解析，避免将分页、范围或科学计数法误作轮数。
  const rounds = values.rounds ?? '2';
  /** 空段不能被忽略，否则一次多值验收可能只覆盖部分指定对象。 */
  function keys(dimension: (typeof dimensions)[number]): string[] {
    const list = values[dimension]?.split(',').map((item) => item.trim()) ?? [];
    if (list.some((item) => !item)) throw new TypeError(`--${dimension} 不能包含空值`);
    return [...new Set(list)];
  }
  const selection = {
    industry: keys('industry'),
    company: keys('company'),
    protocol: keys('protocol'),
    source: keys('source'),
    rounds: /^[1-9]\d*$/u.test(rounds) ? Number(rounds) : NaN,
  };
  assertSelection(selection);
  return selection;
}

/** 从正式行业成员取交集，先核对每个筛选值，再按物理 ID 复用首个匹配行业。 */
export function selectSources(
  composition: SourceComposition,
  selection: Selection,
): AcceptanceTarget[] {
  assertSelection(selection);
  const targets = new Map<string, AcceptanceTarget>();
  const missing = new Map(dimensions.map((key) => [key, new Set(selection[key])]));
  // 1、从各自清单枚举，不能用合并目录把另一行业专有的分区带入本轮。
  for (const { key: industry, companies } of composition.packages) {
    for (const member of companies) {
      const protocol = member.protocol?.kind ?? 'custom';
      for (const entry of physicalSourceCatalog(member.catalog)) {
        const { id, adapterKey, supportStatus } = entry.source;
        if (supportStatus === 'blocked') {
          if (selection.source.includes(adapterKey))
            throw new TypeError(`禁止验收已阻塞来源 ${adapterKey}`);
          continue;
        }
        if (supportStatus !== 'supported' && !selection.source.includes(adapterKey)) continue;
        const fields = { industry, company: member.key, protocol, source: adapterKey };
        if (
          dimensions.some((key) => selection[key].length && !selection[key].includes(fields[key]))
        )
          continue;

        // 1.a、共享来源可同时命中多个指定行业，每个行业均须记为已命中。
        for (const key of dimensions) missing.get(key)?.delete(fields[key]);
        if (!targets.has(id)) targets.set(id, { ...entry, industry, protocol });
      }
    }
  }
  // 2、拼写不符、跨行业错配及只含人工入口均在发出任何请求之前失败。
  for (const [key, values] of missing)
    if (values.size) throw new TypeError(`--${key} 未匹配可验收来源 ${[...values].join(',')}`);
  if (!targets.size) throw new TypeError('未匹配可验收来源');
  return [...targets.values()];
}
