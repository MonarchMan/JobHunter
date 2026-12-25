import path from 'node:path';
import { runDevelopmentWebHost } from '../../../../scripts/build-web-host.mjs';

// 开发命令直接使用当前源码。生产启动脚本使用独立打包的 host/server/main.js。
await runDevelopmentWebHost(path.resolve(import.meta.dirname, '../..'));
