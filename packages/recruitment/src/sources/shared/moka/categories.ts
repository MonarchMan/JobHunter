/** 直接提供职能的门户中，只有与官网 0 分类逐条核对过的站点允许映射“其它”。 */
export const otherSites: ReadonlySet<string> = new Set([
  '100227',
  '146254',
  '169939',
  '169938',
  '168293',
  '168294',
  '170270',
  '171979',
  '168299',
]);

/** 同一物理门户的逻辑渠道共享查询能力，各自声明静态映射。 */
export function supportsCategorySite(siteId: string): boolean {
  return (
    ['28371', '1113', '44201', '78009', '43906'].includes(siteId) ||
    otherSites.has(siteId) ||
    ['4362', '141961', '118867', '170245'].includes(siteId)
  );
}
