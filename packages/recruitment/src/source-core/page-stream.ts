import type {
  SourcePageClient,
  SourcePageCollection,
  SourcePageCollectionPage,
  SourcePageCollectionRequest,
} from './contract.js';
import { SourceError } from './errors.js';
import { withAbort } from './transport.js';

/** 驱动在每个确认点只持有一个未消费页面，终态和异常也经同一通道交付。 */
type Delivery =
  | { type: 'page'; page: SourcePageCollectionPage; acknowledge: () => void }
  | { type: 'complete'; collection: SourcePageCollection }
  | { type: 'error'; error: unknown };

/** 按页读取一次采集会话，只有正常耗尽后才提供覆盖证据。 */
export class SourcePageStream {
  readonly #client: SourcePageClient;
  readonly #request: SourcePageCollectionRequest;
  #started = false;
  #summary?: Omit<SourcePageCollection, 'pages'> & { fetchedPages: number };

  constructor(client: SourcePageClient, request: SourcePageCollectionRequest) {
    this.#client = client;
    this.#request = request;
  }

  /** 消费者提前退出时不能把中间结果当成完整覆盖。 */
  get summary(): Omit<SourcePageCollection, 'pages'> & { fetchedPages: number } {
    if (!this.#summary) throw new Error('Source collection has not finished.');
    return this.#summary;
  }

  /** 1、启动同一会话。2、消费完当前页再确认。3、失败或提前退出时取消并等待释放。 */
  async *[Symbol.asyncIterator](): AsyncGenerator<SourcePageCollectionPage> {
    if (this.#started) throw new Error('Source collection can only be consumed once.');
    this.#started = true;
    if (!this.#client.collect)
      throw new SourceError('access_blocked', 'Browser collection unavailable.');
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, this.#request.signal]);
    signal.throwIfAborted();
    let next = Promise.withResolvers<Delivery>();
    let fetchedPages = 0;
    const done = this.#client
      .collect({
        ...this.#request,
        signal,
        onPage: async (page) => {
          signal.throwIfAborted();
          const ack = Promise.withResolvers<undefined>();
          next.resolve({
            type: 'page',
            page,
            acknowledge: () => {
              ack.resolve(undefined);
            },
          });
          await withAbort(signal, () => ack.promise);
        },
      })
      .then(
        (collection) => {
          next.resolve({ type: 'complete', collection });
        },
        (error: unknown) => {
          next.resolve({ type: 'error', error });
        },
      );
    try {
      for (;;) {
        const event = await next.promise;
        signal.throwIfAborted();
        if (event.type === 'error') throw event.error;
        if (event.type === 'complete') {
          const { pages, ...result } = event.collection;
          // 专项协议可能需要先校验整批，禁止重复返回已经流式交付的页。
          if (fetchedPages && pages.length)
            throw new SourceError('parse_changed', 'Browser returned pages twice.');
          for (const page of pages) {
            signal.throwIfAborted();
            fetchedPages++;
            yield page;
          }
          this.#summary = { ...result, fetchedPages };
          return;
        }
        next = Promise.withResolvers<Delivery>();
        fetchedPages++;
        yield event.page;
        signal.throwIfAborted();
        event.acknowledge();
      }
    } finally {
      controller.abort();
      await done;
    }
  }
}
