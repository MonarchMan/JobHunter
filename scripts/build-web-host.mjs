import { build } from 'esbuild';
import { copyFileSync, globSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');

/** 同时构建三个入口，保持线程、原生扩展和维护子进程的解析规则一致。 */
async function buildWebHost(web, output, development) {
  const outdir = path.join(output, 'host/server');
  const source = development ? 'src' : 'dist';
  const ext = development ? 'ts' : 'js';
  const server = path.join(web, development ? 'src' : 'dist/src', 'server');
  // 打包后 import.meta.url 指向宿主分块。保持与各业务包相同的 ../../prompts 相对位置。
  const promptDir = path.resolve(outdir, '../../prompts');
  mkdirSync(promptDir, { recursive: true });
  const promptNames = new Set();
  for (const file of globSync('packages/*/prompts/*.md', { cwd: root })) {
    const name = path.basename(file);
    if (promptNames.has(name)) throw new Error('Duplicate bundled prompt: ' + name);
    promptNames.add(name);
    copyFileSync(path.join(root, file), path.join(promptDir, name));
  }

  /** 原生扩展、日志线程和按需加载的包须保留各自的文件布局及 ESM 入口。 */
  const runtimePackages = {
    name: 'runtime-packages',
    setup(builder) {
      builder.onResolve({ filter: /^[a-z@]/ }, async (args) => {
        if (args.pluginData || args.path.startsWith('node:') || args.path.startsWith('@jobhunter/'))
          return;
        if (args.kind !== 'dynamic-import' && !['better-sqlite3', 'pino'].includes(args.path))
          return;
        // 从原导入方解析 pnpm 的包导出。输出相对路径，避免依赖 Web 恰好安装了业务包的依赖。
        const result = await builder.resolve(args.path, {
          kind: args.kind,
          resolveDir: args.resolveDir,
          pluginData: true,
        });
        if (result.errors.length) return { errors: result.errors };
        return {
          path: path.relative(outdir, result.path).split(path.sep).join('/'),
          external: true,
        };
      });
    },
  };

  // 同一次构建共享 ESM 模块实例，确保入口持有的锁和任务工厂读取的锁属于同一实例。
  await build({
    absWorkingDir: root,
    entryPoints: {
      main: path.join(server, 'web-host.' + ext),
      'task-thread-main': path.join(server, 'task-thread-main.' + ext),
      'sqlite-maintenance-main': path.join(
        root,
        'packages/common',
        source,
        'tasks/maintenance/sqlite-maintenance-main.' + ext,
      ),
    },
    ...(development ? { conditions: ['development', 'module'] } : {}),
    entryNames: '[name]',
    outdir,
    bundle: true,
    splitting: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    // 合并进 ESM 的 CommonJS 依赖仍通过 require 读取 Node 内置模块。
    banner: {
      js: "import { createRequire as nodeRequire } from 'node:module'; const require = nodeRequire(import.meta.url);",
    },
    sourcemap: 'linked',
    sourcesContent: !development,
    plugins: [runtimePackages],
  });
}

/** 每次由当前源码生成独立的开发宿主。不同数据目录的并发启动不共用可变文件。 */
export async function runDevelopmentWebHost(web) {
  const output = await mkdtemp(path.join(web, '.next-dev-host-'));
  try {
    await buildWebHost(web, output, true);
    await import(pathToFileURL(path.join(output, 'host/server/main.js')).href);
  } finally {
    // 主入口等待任务线程和 Next 退出，异常启动也只回收本次创建的目录。
    await rm(output, { recursive: true, force: true, maxRetries: 3 });
  }
}

// 生产构建由 pnpm build 调用，沿用 tsc 输出和原有的部署路径。
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url)
  await buildWebHost(path.join(root, 'apps/web'), path.join(root, 'apps/web/dist'), false);
