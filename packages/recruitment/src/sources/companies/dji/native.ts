/** 等待官网自身公开客户端就绪；隔离匿名页面不加载用户登录资料。 */
export function djiRuntimeReady(): boolean {
  interface Require {
    m: Record<string, unknown>;
  }
  const root = globalThis as unknown as {
    webpackChunkmage_cli_jsonp?: { push(v: unknown): unknown };
    __jobhunterDjiRequire?: Require;
  };
  if (
    !root.webpackChunkmage_cli_jsonp ||
    root.webpackChunkmage_cli_jsonp.push === Array.prototype.push
  )
    return false;
  if (!root.__jobhunterDjiRequire)
    root.webpackChunkmage_cli_jsonp.push([
      ['jobhunter_dji_bridge'],
      {},
      (require: Require) => {
        root.__jobhunterDjiRequire = require;
      },
    ]);
  return typeof root.__jobhunterDjiRequire?.m['0wyxq0'] === 'function';
}

/** 只调用已验证的公开职位列表，不提供任意 URL、投递或候选人操作。 */
export async function invokeDjiList(input: {
  channel: 'intern' | 'campus' | 'social';
  page: number;
  limit: number;
  categoryIds?: readonly string[];
}): Promise<unknown> {
  const root = globalThis as unknown as {
    __jobhunterDjiRequire?: (key: string) => {
      default?: (path: string) => { post(body: unknown): Promise<unknown> };
    };
  };
  const factory = root.__jobhunterDjiRequire?.('0wyxq0').default;
  if (
    typeof factory !== 'function' ||
    !['intern', 'campus', 'social'].includes(input.channel) ||
    !Number.isSafeInteger(input.page) ||
    !Number.isSafeInteger(input.limit) ||
    input.limit < 1 ||
    input.limit > 50 ||
    input.page < 1
  )
    throw new Error('DJI official list invocation changed.');
  return factory('/api/outer/ats-apply/website/jobs/v2').post({
    orgId: 'dji',
    siteId:
      input.channel === 'intern' ? '168240' : input.channel === 'campus' ? '143359' : '170070',
    limit: input.limit,
    offset: (input.page - 1) * input.limit,
    needStat: true,
    jobIdTopList: [],
    ...(input.categoryIds?.length ? { zhinengIds: input.categoryIds } : {}),
    customFields: {},
    site: input.channel === 'campus' ? 'campus' : 'social',
    locale: 'zh-CN',
  });
}
