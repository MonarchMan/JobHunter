import http from 'node:http';
import https from 'node:https';

/** 在宿主启动阶段设定直连；工作线程和子进程继承处理后的环境。 */
export function configureDirectNetwork(): void {
  for (const key of Object.keys(process.env)) {
    if (/^(?:http|https|all|no)_proxy$/iu.test(key)) Reflect.deleteProperty(process.env, key);
  }
  process.env.NODE_USE_ENV_PROXY = '0';
  process.env.NO_PROXY = '*';

  // Node 可在入口执行前就按启动环境创建代理 Agent，修改环境只对后续初始化生效。
  const options = { keepAlive: true, scheduling: 'lifo' as const, timeout: 5000 };
  http.globalAgent = new http.Agent(options);
  https.globalAgent = new https.Agent(options);
}
