import { build } from 'esbuild';
import { copyFileSync, globSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const outdir = path.join(root, 'apps/web/dist/host/server');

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
      if (args.kind !== 'dynamic-import' && !['better-sqlite3', 'pino'].includes(args.path)) return;
      // 从原导入方解析 pnpm 的包导出。输出相对路径，避免依赖 Web 恰好安装了业务包的依赖。
      const result = await builder.resolve(args.path, {
        kind: args.kind,
        resolveDir: args.resolveDir,
        pluginData: true,
      });
      if (result.errors.length) return { errors: result.errors };
      return { path: path.relative(outdir, result.path).split(path.sep).join('/'), external: true };
    });
  },
};

// 同一次构建共享 ESM 模块实例，确保入口持有的锁和任务工厂读取的锁属于同一实例。
await build({
  absWorkingDir: root,
  entryPoints: [
    'apps/web/dist/src/server/main.js',
    'apps/web/dist/src/server/task-thread-main.js',
    'packages/common/dist/tasks/maintenance/sqlite-maintenance-main.js',
  ],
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
  plugins: [runtimePackages],
});
