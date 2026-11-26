/** 正式宿主在宣告就绪前初始化 Web 查询容器；构建与隔离夹具不触碰用户数据。 */
export async function register(): Promise<void> {
  if (
    process.env.NEXT_RUNTIME !== 'nodejs' ||
    process.env.NODE_ENV !== 'production' ||
    process.env.NEXT_PHASE === 'phase-production-build' ||
    process.env.JOBHUNTER_BROWSER_TEST_RUN_ID ||
    !process.env.TASK_HOST_TOKEN
  )
    return;
  // 1、动态导入避免构建或 Edge 入口加载数据库与业务运行时。
  const { getWebContainer } = await import('./src/server/container.js');
  // 2、不吞掉启动异常；宿主必须完成迁移、写入保护和计划协调后才可接收请求。
  await getWebContainer();
}
