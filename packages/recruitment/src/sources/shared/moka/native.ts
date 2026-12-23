/** 只桥接两种已核实的官网 HTTP 客户端，不扫描导出、复制密钥或复用用户会话。 */
export function mokaRuntimeReady(): false | 'jobs' | 'jobs/v2' {
  interface Require {
    m: Record<string, unknown>;
  }
  const root = globalThis as unknown as {
    webpackChunkmage_cli_jsonp?: { push(value: unknown): unknown };
    __jobhunterMokaRequire?: Require;
  };
  if (
    !root.webpackChunkmage_cli_jsonp ||
    root.webpackChunkmage_cli_jsonp.push === Array.prototype.push
  )
    return false;
  if (!root.__jobhunterMokaRequire)
    root.webpackChunkmage_cli_jsonp.push([
      ['jobhunter_moka_bridge'],
      {},
      (require: Require) => {
        root.__jobhunterMokaRequire = require;
      },
    ]);
  if (typeof root.__jobhunterMokaRequire?.m['0wyxq0'] === 'function') return 'jobs/v2';
  return typeof root.__jobhunterMokaRequire?.m.L6B4yH === 'function' ? 'jobs' : false;
}

/** 固定已核实的公司和站点；仅允许公开职位列表、单条职位详情，不提供任意 API。 */
export async function invokeMoka(input: {
  orgId: string;
  siteId: string;
  site: 'campus' | 'social';
  operation: 'list' | 'detail';
  endpoint: 'jobs' | 'jobs/v2';
  limit: number;
  page?: number;
  id?: string;
}): Promise<unknown> {
  const root = globalThis as unknown as {
    __jobhunterMokaRequire?: ((key: string) => {
      default?: (path: string) => { post(body: unknown): Promise<unknown> };
    }) & { m: Record<string, unknown> };
  };
  const permitted = {
    'jingchi:2137': 'campus',
    'jingchi:2138': 'social',
    'robosense:141961': 'campus',
    'robosense:69887': 'campus',
    'robosense:118867': 'social',
    'robosense:77883': 'social',
    'amec:28371': 'social',
    'amec:4362': 'campus',
    'amec:146254': 'campus',
    'huahong:78009': 'campus',
    'hygon:169938': 'social',
    'hygon:169939': 'campus',
    'cambricon:1113': 'social',
    'jingweihengrun:168293': 'campus',
    'jingweihengrun:168294': 'campus',
    'jingweihengrun:170270': 'campus',
    'jingweihengrun:171979': 'social',
    'jingweihengrun:168299': 'social',
    'jingweihengrun:170245': 'social',
    'cambricon:44201': 'campus',
  };
  if (permitted[`${input.orgId}:${input.siteId}` as keyof typeof permitted] !== input.site)
    throw new Error('Unsupported official Moka site.');
  const modern = typeof root.__jobhunterMokaRequire?.m['0wyxq0'] === 'function';
  // 运行中客户端切换会改变分页步长，须停止本轮，不能跨接口续页。
  if (
    input.endpoint !== (modern ? 'jobs/v2' : 'jobs') ||
    !Number.isSafeInteger(input.limit) ||
    input.limit < 1 ||
    input.limit > (modern ? 50 : 100)
  )
    throw new Error('Official Moka pagination changed.');
  const factory = root.__jobhunterMokaRequire?.(modern ? '0wyxq0' : 'L6B4yH').default;
  if (typeof factory !== 'function') throw new Error('Official Moka client changed.');
  if (input.operation === 'list' && Number.isSafeInteger(input.page) && (input.page ?? 0) > 0)
    return factory(
      modern ? '/api/outer/ats-apply/website/jobs/v2' : '/api/outer/ats-apply/website/jobs',
    ).post({
      orgId: input.orgId,
      siteId: modern ? input.siteId : Number(input.siteId),
      site: input.site,
      limit: input.limit,
      offset: ((input.page ?? 1) - 1) * input.limit,
      needStat: true,
      jobIdTopList: [],
      customFields: {},
      locale: 'zh-CN',
    });
  if (
    input.operation === 'detail' &&
    input.id &&
    /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(input.id)
  )
    return factory('/api/outer/ats-apply/website/job').post({
      orgId: input.orgId,
      siteId: Number(input.siteId),
      jobId: input.id,
      locale: 'zh-CN',
    });
  throw new Error('Unsupported public Moka operation.');
}
