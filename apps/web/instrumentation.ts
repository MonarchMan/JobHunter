/** 正式宿主在就绪前初始化查询容器，开发宿主在后台编译常用入口。 */
export async function register(): Promise<void> {
  if (
    process.env.NEXT_RUNTIME !== 'nodejs' ||
    process.env.NEXT_PHASE === 'phase-production-build' ||
    process.env.JOBHUNTER_BROWSER_TEST_RUN_ID ||
    !process.env.TASK_HOST_TOKEN
  )
    return;
  if (process.env.NODE_ENV === 'development') {
    const { warmDevelopmentRoutes } = await import('./src/server/dev-route-warmup.js');
    // 开发服务器必须先完成注册，才能响应自身的编译请求。
    void warmDevelopmentRoutes();
    return;
  }
  if (process.env.NODE_ENV !== 'production') return;
  // 1、动态导入避免构建或 Edge 入口加载数据库与业务运行时。
  const { getWebContainer } = await import('./src/server/container.js');
  // 2、不吞掉启动异常；宿主必须完成迁移、写入保护和计划协调后才可接收请求。
  await getWebContainer();
}
