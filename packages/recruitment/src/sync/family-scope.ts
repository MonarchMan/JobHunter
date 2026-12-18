import { z } from 'zod';
import { contentHash } from '@jobhunter/common/domain';
import { jobTaxonomyRules, type CanonicalJobFamily } from '@jobhunter/recruitment/domain';
import type {
  DiscoverContext,
  DiscoveryEvent,
  JobSourceAdapter,
} from '@jobhunter/recruitment/source-contracts';

/** 所有来源共用编译期分类依据，单次计算避免每轮重复序列化整份词典。 */
const taxonomyHash = contentHash(jobTaxonomyRules);

/** 限制持久化证据的寿命和查询长度。每个物理来源独立，不能跨渠道套用分类 ID。 */
const evidence = z.object({
  familyScope: z.string(),
  observedAt: z.number().int(),
  remaining: z.number().int().min(1).max(2),
  ids: z.array(z.string().min(1).max(80)).min(1).max(100),
});

/** 全量轮次建立当前目标对应的官网分类并集，定期重新核对交叉分类和新增分类。 */
export class FamilyScope {
  readonly #key: string;
  readonly #counts = new Map<string, number>();
  readonly #selected = new Set<string>();
  readonly #matched = new Set<string>();
  #observations = 0;

  public constructor(
    private readonly adapter: JobSourceAdapter,
    private readonly families: readonly CanonicalJobFamily[],
    private readonly now: number,
    config: unknown,
  ) {
    this.#key = contentHash({
      adapter: adapter.metadata.key,
      families,
      config,
      taxonomy: taxonomyHash,
    });
  }

  /** 每个已核实的列表身份恰好观察一次。仅缺正文时保留所在分类，待后续补齐。 */
  public observe(raw: unknown, family: string | null): void {
    if (!this.adapter.categoryId) return;
    const id = this.adapter.categoryId(raw);
    if (!id) return;
    this.#observations++;
    this.#counts.set(id, (this.#counts.get(id) ?? 0) + 1);
    if (!family) this.#selected.add(id);
    else if (this.families.some((target) => target === family)) {
      this.#matched.add(family);
      this.#selected.add(id);
    }
  }

  /** 受限扫描只能证明已返回职位仍在，不能据此关闭其他职位。 */
  public async *discover(context: DiscoverContext<unknown>): AsyncIterable<DiscoveryEvent> {
    const categoryId = this.adapter.categoryId;
    if (!categoryId || !this.families.length) {
      yield* this.adapter.discover(context);
      return;
    }
    const prior = evidence.safeParse(context.cursor);
    if (
      prior.success &&
      prior.data.familyScope === this.#key &&
      prior.data.observedAt <= this.now &&
      this.now - prior.data.observedAt < 72 * 60 * 60_000
    ) {
      // 1、受限结果为空或官网忽略分类时，退回原入口。网络和协议异常仍向上传递。
      const ids = new Set(prior.data.ids);
      let emitted = false;
      let drift = false;
      let fallback = false;
      let completed = false;
      for await (const event of this.adapter.discover({
        ...context,
        categoryIds: prior.data.ids,
      })) {
        // 完成事件之后的异常事件留给同步服务按原协议拒绝。
        if (completed) {
          yield event;
          continue;
        }
        if (event.type === 'job') {
          drift ||= !ids.has(categoryId(event.job.raw) ?? '');
          if (drift && !emitted) {
            fallback = true;
            break;
          }
          emitted = true;
        }
        if (event.type === 'complete') {
          if (!emitted && event.coverage === 'complete' && event.discoveredCount === 0) {
            fallback = true;
            break;
          }
          completed = true;
          yield {
            ...event,
            cursor: { ...prior.data, remaining: drift ? 0 : prior.data.remaining - 1 },
            diagnostics: {
              reason: null,
              retryable: false,
              ...event.diagnostics,
              absenceReliable: false,
            },
          };
          continue;
        }
        if (emitted) yield event;
      }
      if (!fallback) return;
      context.signal.throwIfAborted();
    }
    // 2、仅在可靠全量、每条职位均有分类、每个目标均有对应官网分类时缩小下一轮。
    for await (const event of this.adapter.discover(context)) {
      if (event.type !== 'complete' || event.cursor !== null) {
        yield event;
        continue;
      }
      // 交叉职类需整类保留。按真实可省去的行数估算收益，防止额外分页反而增加请求。
      let excluded = 0;
      for (const [id, count] of this.#counts) {
        if (!this.#selected.has(id)) excluded += count;
      }
      const usable =
        event.coverage === 'complete' &&
        event.diagnostics?.absenceReliable === true &&
        this.#observations === event.discoveredCount &&
        this.families.every((family) => this.#matched.has(family)) &&
        excluded >= this.#observations * 0.1;
      yield {
        ...event,
        cursor: usable
          ? { familyScope: this.#key, observedAt: this.now, remaining: 2, ids: [...this.#selected] }
          : { remaining: 0 },
      };
    }
  }
}
