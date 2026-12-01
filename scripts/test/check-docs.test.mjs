import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkDocs } from '../check-docs.mjs';

const roots = [];
const spec = '001-synthetic';

/** 建立最小可校验目录，避免每个负向用例复制真实仓库。 */
async function createDocumentation() {
  const root = await mkdtemp(path.join(tmpdir(), 'jobhunter-docs-'));
  roots.push(root);
  await mkdir(path.join(root, 'docs'));
  await mkdir(path.join(root, 'specs', spec), { recursive: true });
  await Promise.all([
    writeFile(path.join(root, 'AGENTS.md'), '# 工程规则\n'),
    writeFile(path.join(root, 'specs/README.md'), `| \`${spec}\` | 合成规格 |\n`),
    ...['spec.md', 'design.md', 'tasks.md'].map((file) =>
      writeFile(path.join(root, 'specs', spec, file), '> 状态：Draft\n'),
    ),
  ]);
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('documentation checker', () => {
  it('finds missing triplet files', async () => {
    const root = await createDocumentation();
    await rm(path.join(root, 'specs', spec, 'tasks.md'));
    expect((await checkDocs(root)).errors).toEqual([
      `Missing specification file: specs/${spec}/tasks.md`,
    ]);
  });

  it('finds broken relative links', async () => {
    const root = await createDocumentation();
    await writeFile(path.join(root, 'docs/broken.md'), '[missing](./does-not-exist.md)\n');
    expect((await checkDocs(root)).errors).toEqual([
      'Broken link in docs/broken.md: ./does-not-exist.md',
    ]);
  });
});
