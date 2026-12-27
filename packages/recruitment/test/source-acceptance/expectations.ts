import type { FirstPartySourceSeed } from '../../src/sources/catalog/types.js';
import type { RecruitmentCategory } from '../../src/ports/job-query.js';

/** 仅列出逐条归类或官网不标性质的入口。其余混合门户仍需遵守分流后的渠道约束。 */
const mixedCategories = new Map<string, readonly (RecruitmentCategory | null)[]>([
  ['ecoflow.campus', ['campus', 'internship']],
  ['sungrow.social', ['social', 'internship']],
  ['growatt.social', [null]],
  ['shoto.social', [null]],
  ['wanxiang.social', [null]],
  ['welion.social', [null]],
  ['xupai.social', [null]],
  ['ztt.social', [null]],
]);

/** 用独立的预期值核对实际入库的性质，防止分流失效后把整个混合列表当成有效结果。 */
export function acceptsCategory(
  { channel, source }: FirstPartySourceSeed,
  category: string | null,
): boolean {
  const expected =
    source.recruitmentType === 'mixed' ? mixedCategories.get(source.adapterKey) : undefined;
  return expected
    ? expected.some((value) => value === category)
    : category === (channel.type === 'intern' ? 'internship' : channel.type);
}

/** 同一官方系统的分区共用编号。万向官网与前程无忧专题等独立系统按物理来源分别核算。 */
const sharedPartitions = [
  ['futu.intern', 'futu.intern.social'],
  ['jsfund.intern', 'jsfund.intern.social'],
  ['thfund.intern', 'thfund.intern.social'],
  ['ruijie.campus', 'ruijie.campus.star'],
  ['weride.intern', 'weride.intern.social'],
  ['hesai.intern', 'hesai.intern.social'],
  ['bambulab.intern', 'bambulab.intern.social'],
  ['anker.intern', 'anker.intern.social'],
  ['mammotion.intern', 'mammotion.intern.social'],
  ['robosense.intern', 'robosense.intern.talent'],
  ['robosense.campus', 'robosense.campus.talent'],
  ['zeron.intern', 'zeron.intern.social'],
  ['honor.campus', 'honor.phd'],
  ['lenovo.campus', 'lenovo.campus.leaders'],
  ['insta360.intern', 'insta360.intern.social'],
  ['minimax.intern', 'minimax.intern.social'],
  ['dptechnology.intern', 'dptechnology.intern.social'],
  ['papegames.intern', 'papegames.intern.social'],
  ['moonshot.intern', 'moonshot.intern.social'],
  ['stepfun.intern', 'stepfun.intern.social'],
  ['zhipu.intern', 'zhipu.intern.social'],
  ['hypergryph.intern', 'hypergryph.intern.social'],
  ['pwrd.intern', 'pwrd.intern.social'],
  ['didi.campus', 'didi.campus.elite'],
  ['eve.social', 'eve.staff'],
  ['huayou.social', 'huayou.blue-collar'],
  ['greelto.social', 'greelto.social.staff'],
  ['lixiang.intern', 'lixiang.intern.social'],
];

/** 跨分区核对仅限同一轮、同一渠道、同一编号空间，不改变生产库的物理来源身份。 */
export function checkPartitionIds(
  owners: Map<string, string>,
  { channel, source }: FirstPartySourceSeed,
  round: number,
  observations: ReadonlySet<string>,
): void {
  const namespace = sharedPartitions.find((keys) => keys.includes(source.adapterKey));
  if (!namespace) return;
  for (const externalId of observations) {
    const identity = JSON.stringify([channel.id, namespace[0], round, externalId]);
    const owner = owners.get(identity);
    if (owner && owner !== source.id) throw new Error('同渠道的共享编号分区重复入库。');
    owners.set(identity, source.id);
  }
}
