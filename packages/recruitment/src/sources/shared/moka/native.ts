/** 只桥接两种已核实的官网 HTTP 客户端，不扫描导出、复制密钥或复用用户会话。 */
export function mokaRuntimeReady(): boolean {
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
  return (
    typeof root.__jobhunterMokaRequire?.m['0wyxq0'] === 'function' ||
    typeof root.__jobhunterMokaRequire?.m.L6B4yH === 'function'
  );
}

/** 固定已核实的公司和站点；仅允许公开职位列表、单条职位详情，不提供任意 API。 */
export async function invokeMoka(input: {
  orgId: string;
  siteId: string;
  site: 'campus' | 'social';
  operation: 'list' | 'detail';
  limit: number;
  categoryIds?: readonly string[];
  page?: number;
  id?: string;
}): Promise<unknown> {
  const root = globalThis as unknown as {
    __jobhunterMokaRequire?: ((key: string) => {
      default?: (path: string) => { post(body: unknown): Promise<unknown> };
    }) & { m: Record<string, unknown> };
  };
  const permitted = {
    'metax-tech:58131': 'campus',
    'metax-tech:58147': 'social',
    'futu5:141186': 'campus',
    'futu5:141927': 'social',
    'ubiquantrecruit:37031': 'campus',
    'webankhr:20060': 'campus',
    'webankhr:16056': 'campus',
    'ruijie:136206': 'campus',
    'ruijie:188133': 'campus',
    'ruijie:26518': 'social',
    'jsfund:43906': 'campus',
    'jsfund:44330': 'campus',
    'jsfund:44123': 'social',
    'gigadevice:92215': 'campus',
    'gigadevice:100227': 'social',
    'quectel:65934': 'campus',
    'thfund:46219': 'campus',
    'thfund:46218': 'social',
    'zte:46903': 'campus',
    'zte:47588': 'social',
    'whfhtx:73922': 'campus',
    'whfhtx:73921': 'social',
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
  // 两套页面提供相同的公开列表能力，客户端模块只决定初始化方式。
  if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 50)
    throw new Error('Official Moka pagination changed.');
  const client = root.__jobhunterMokaRequire;
  const moduleId = typeof client?.m['0wyxq0'] === 'function' ? '0wyxq0' : 'L6B4yH';
  if (typeof client?.m[moduleId] !== 'function') throw new Error('Official Moka client changed.');
  const factory = client(moduleId).default;
  if (typeof factory !== 'function') throw new Error('Official Moka client changed.');
  if (input.operation === 'list' && Number.isSafeInteger(input.page) && (input.page ?? 0) > 0)
    return factory('/api/outer/ats-apply/website/jobs/v2').post({
      orgId: input.orgId,
      siteId: input.siteId,
      site: input.site,
      limit: input.limit,
      offset: ((input.page ?? 1) - 1) * input.limit,
      needStat: true,
      jobIdTopList: [],
      ...(input.categoryIds?.length ? { zhinengIds: input.categoryIds } : {}),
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
