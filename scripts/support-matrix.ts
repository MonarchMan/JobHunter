import { readFile, writeFile } from 'node:fs/promises';
import { format } from 'prettier';
import {
  firstPartyIndustryPackages,
  resolveIndustryDirectory,
  type SourceChannel,
} from '../packages/recruitment/src/sources/catalog/industry-packages.js';

const target = new URL('../packages/recruitment/SUPPORT_MATRIX.md', import.meta.url);
const columns = ['intern', 'campus', 'social'] as const;

/** 从内置插件的纯目录生成官网矩阵，不读取用户开关、同步状态或本地数据库。 */
async function renderMatrix(): Promise<string> {
  // 1、按公司 ID 合并跨行业渠道。与来源页一致，仅在必要入口存在且全部受支持时打勾。
  const { catalog, companyIdsByIndustry } = resolveIndustryDirectory();
  const companies = new Map<string, { name: string; supported: Set<SourceChannel> }>();
  for (const { company, channel, sources } of catalog) {
    const row = companies.get(company.id) ?? {
      name: company.name,
      supported: new Set<SourceChannel>(),
    };
    const required = sources.filter((source) => source.coverageRole === 'required');
    if (required.length && required.every((source) => source.supportStatus === 'supported')) {
      row.supported.add(channel.type);
    }
    companies.set(company.id, row);
  }

  const lines = [
    '# 官网来源支持矩阵',
    '',
    `共收录 ${String(firstPartyIndustryPackages.length)} 个行业、${String(companies.size)} 家公司（跨行业去重）。`,
    '',
    '✅ 支持同步　❌ 暂不支持同步',
  ];

  // 2、行业沿用插件展示顺序，公司按来源页的 SQLite 名称、ID 二进制顺序排列。
  const ordered = [...companies].sort(
    ([idA, a], [idB, b]) =>
      Buffer.compare(Buffer.from(a.name), Buffer.from(b.name)) ||
      Buffer.compare(Buffer.from(idA), Buffer.from(idB)),
  );
  for (const { key, industry } of firstPartyIndustryPackages) {
    const members = new Set(companyIdsByIndustry.get(key));
    lines.push(
      '',
      `## ${industry}（${String(members.size)} 家）`,
      '',
      '| 公司 | 实习 | 校招 | 社招 |',
      '| --- | :---: | :---: | :---: |',
    );
    for (const [id, { name, supported }] of ordered) {
      if (!members.has(id)) continue;
      const marks = columns.map((type) => (supported.has(type) ? '✅' : '❌'));
      lines.push(`| ${name.replaceAll('|', '\\|')} | ${marks.join(' | ')} |`);
    }
  }
  return format(lines.join('\n'), { parser: 'markdown' });
}

const matrix = await renderMatrix();
if (process.argv.includes('--check')) {
  if ((await readFile(target, 'utf8')).replaceAll('\r\n', '\n') !== matrix) {
    throw new Error('官网来源支持矩阵与插件目录不一致，请运行 pnpm docs:matrix 更新。');
  }
} else {
  await writeFile(target, matrix);
}
