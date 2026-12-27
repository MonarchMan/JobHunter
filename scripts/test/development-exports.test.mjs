import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const repositoryRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const packageManifests = ['common', 'recruitment', 'user', 'matching'].map(
  (owner) => `packages/${owner}/package.json`,
);

/** 读取仓库内 JSON 文件，供开发导出契约测试复用。 */
function readJson(relativePath) {
  return JSON.parse(readFileSync(path.join(repositoryRoot, relativePath), 'utf8'));
}

/** 在指定应用目录按 Node 条件解析内部包，但不实际加载模块。 */
function resolvePackages(conditions, specifiers) {
  const script = `console.log(JSON.stringify(${JSON.stringify(
    specifiers,
  )}.map((specifier) => [specifier, import.meta.resolve(specifier)])))`;
  const result = spawnSync(
    process.execPath,
    [
      ...conditions.flatMap((condition) => ['--conditions', condition]),
      '--input-type=module',
      '-e',
      script,
    ],
    { cwd: path.join(repositoryRoot, 'apps/web'), encoding: 'utf8' },
  );
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout.trim());
}

describe('workspace development exports', () => {
  it('根命令可跨平台执行', () => {
    for (const [name, command] of Object.entries(readJson('package.json').scripts))
      expect(command, name).not.toMatch(/(?:&&|\|\||[;&|<>`\r\n])/);
  });

  it('Web 从源码加载开发入口，默认从构建产物加载相同的公开入口', () => {
    // 1、自动收集四个模块的具名导出，另用真实子路径验证配置通配符。
    const specifiers = ['@jobhunter/common/config/config'];
    for (const file of packageManifests) {
      const manifest = readJson(file);
      for (const [key, entry] of Object.entries(manifest.exports)) {
        expect(Object.keys(entry)[0], key).toBe('development');
        if (!key.includes('*')) specifiers.push(manifest.name + key.slice(1));
      }
    }
    // 2、每种条件只启动一次 Node，避免按模块反复启动子进程。
    for (const [entry, url] of resolvePackages(['development'], specifiers)) {
      expect(url, entry).toMatch(/\/src\/.*\.ts$/u);
    }
    for (const [entry, url] of resolvePackages([], specifiers)) {
      expect(url, entry).toMatch(/\/dist\/.*\.js$/u);
    }
  });

  it('loads Web and task entry points without build artifacts or unused task clients', () => {
    const rootUrl = pathToFileURL(`${repositoryRoot}${path.sep}`).href;
    const webUrl = pathToFileURL(
      path.join(repositoryRoot, 'apps/web/src/server/container.ts'),
    ).href;
    const workerUrl = pathToFileURL(
      path.join(repositoryRoot, 'apps/web/src/server/task-runtime.ts'),
    ).href;
    const script = `
      import { registerHooks } from 'node:module';
      const lazy = new Set(['playwright', 'imapflow', 'mailparser', 'mammoth', 'tesseract.js', '@tesseract.js-data/chi_sim', '@tesseract.js-data/eng', '@modelcontextprotocol/server', '@modelcontextprotocol/node']);
      registerHooks({
        resolve(specifier, context, nextResolve) {
          if (lazy.has(specifier)) throw new Error('Task dependency loaded on startup: ' + specifier);
          const resolved = nextResolve(specifier, context);
          if (resolved.url.startsWith(${JSON.stringify(rootUrl)}) &&
              /\\/(?:apps\\/[^/]+|packages\\/(?:mail\\/)?[^/]+)\\/dist\\//u.test(resolved.url)) {
            throw new Error('Development loaded a workspace build artifact: ' + resolved.url);
          }
          return resolved;
        }
      });
      await import(${JSON.stringify(webUrl)});
      await import(${JSON.stringify(workerUrl)});
    `;
    const result = spawnSync(
      process.execPath,
      ['--conditions=development', '--import', 'tsx', '--input-type=module', '-e', script],
      { cwd: repositoryRoot, encoding: 'utf8', timeout: 90_000 },
    );
    expect(result.status, result.stderr).toBe(0);
  }, 180_000);

  it('keeps lightweight responsibility entries isolated from heavy runtime implementations', () => {
    // 1、从实际公开 exports 收集全部契约，避免新增入口绕过重运行时隔离验收。
    const contracts = new Set(['@jobhunter/common/domain']);
    for (const owner of ['common', 'recruitment', 'user', 'matching']) {
      const manifest = readJson(`packages/${owner}/package.json`);
      for (const [key, entry] of Object.entries(manifest.exports)) {
        if (!key.includes('contracts') && !entry.development.includes('/contracts/')) continue;
        if (key.includes('*')) {
          const directory = path.dirname(entry.development);
          for (const file of readdirSync(path.join(repositoryRoot, 'packages', owner, directory))) {
            if (file.endsWith('.ts'))
              contracts.add(`@jobhunter/${owner}${key.slice(1).replace('*', file.slice(0, -3))}`);
          }
        } else contracts.add(`@jobhunter/${owner}${key.slice(1)}`);
      }
    }
    const cases = [
      ...[...contracts].sort().map((specifier) => ({
        specifier,
        forbidden: [
          '/packages/common/src/agent/runner.ts',
          '/packages/common/src/models/',
          '/packages/user/src/resume/parsers/',
          '/packages/user/src/resume/ocr/index.ts',
          '/packages/recruitment/src/platform/connectors/',
          '/packages/recruitment/src/mail/connectors/',
          '/node_modules/better-sqlite3/',
          '/node_modules/playwright/',
          '/node_modules/pdfjs-dist/',
          '/node_modules/tesseract.js/',
        ],
      })),
      {
        specifier: '@jobhunter/recruitment/catalog-data',
        forbidden: [
          '/packages/recruitment/src/sources/catalog/registry.ts',
          '/packages/recruitment/src/sources/catalog/runtime.ts',
          '/packages/recruitment/src/sources/catalog/default-runtime.ts',
          '/packages/recruitment/src/sources/companies/',
          '/packages/recruitment/src/sources/shared/',
          '/packages/recruitment/src/tasks/',
        ],
        // 行业包可组合公司的纯目录，但不得由目录继续加载适配器或运行时。
        allowCompanyCatalog: true,
      },
      {
        specifier: '@jobhunter/recruitment/mail-metadata',
        forbidden: [
          '/packages/recruitment/src/mail/connectors/gmail.ts',
          '/packages/recruitment/src/mail/connectors/graph.ts',
          '/packages/recruitment/src/mail/connectors/imap.ts',
          '/node_modules/imapflow/',
          '/node_modules/mailparser/',
        ],
      },
      {
        specifier: '@jobhunter/user/media',
        forbidden: [
          '/packages/user/src/resume/parsers/',
          '/packages/user/src/resume/ocr/',
          '/node_modules/pdfjs-dist/',
          '/node_modules/tesseract.js/',
          '/node_modules/mammoth/',
        ],
      },
      {
        specifier: '@jobhunter/user/ocr-contracts',
        forbidden: [
          '/packages/user/src/resume/ocr/index.ts',
          '/node_modules/tesseract.js/',
          '/node_modules/@tesseract.js-data/',
        ],
      },
    ];
    for (const item of cases) {
      const script = `
        import { registerHooks } from 'node:module';
        const forbidden = ${JSON.stringify(item.forbidden)};
        registerHooks({
          resolve(specifier, context, nextResolve) {
            const resolved = nextResolve(specifier, context);
            const normalized = resolved.url.replaceAll('\\\\', '/');
            const companyCatalog = ${JSON.stringify(item.allowCompanyCatalog ?? false)} &&
              new RegExp('/packages/recruitment/src/sources/companies/[^/]+/catalog[.]ts$').test(new URL(normalized).pathname);
            const match = forbidden.find((part) => normalized.includes(part));
            if (match && !companyCatalog) throw new Error(${JSON.stringify(item.specifier)} + ' loaded ' + match);
            return resolved;
          }
        });
        await import(${JSON.stringify(item.specifier)});
      `;
      const result = spawnSync(
        process.execPath,
        ['--conditions=development', '--import', 'tsx', '--input-type=module', '-e', script],
        { cwd: path.join(repositoryRoot, 'apps/web'), encoding: 'utf8', timeout: 90_000 },
      );
      expect(result.status, `${item.specifier}: ${result.stderr}`).toBe(0);
    }
  }, 180_000);
});
