import { glob, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { cruise } from 'dependency-cruiser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const configuration = require('../../.dependency-cruiser.cjs');

describe('dependency boundaries', () => {
  it('rejects an intentional domain to database import', async () => {
    const options = { ...configuration.options };
    delete options.exclude;
    delete options.includeOnly;
    const result = await cruise(['packages/common/test/domain/fixtures/forbidden-import.ts'], {
      ...options,
      outputType: 'err-long',
      ruleSet: { forbidden: configuration.forbidden },
      validate: true,
    });
    expect(result.exitCode).not.toBe(0);
    expect(JSON.stringify(result.output)).toContain('domain-is-pure');
  }, 20_000);
});

// 同一 SQLite 内仍需遵守模块数据所有权，包依赖本身无法发现跨模块 SQL。
it.each([
  ['matching', 'jobs|companies|job_sources|candidate_profiles|profile_versions|agent_runs|tasks'],
  [
    'common',
    'jobs|job_observations|source_job_details|companies|job_sources|candidate_profiles|profile_versions|drill_turns|job_metadata',
  ],
  ['user', 'jobs|companies|job_sources|job_metadata|agent_runs'],
  [
    'recruitment',
    'candidate_profiles|profile_versions|files|file_entity_mappings|project_dossiers|drill_sessions|job_metadata',
  ],
])('%s 通过公开端口访问其他模块的表', async (module, tables) => {
  const pattern = new RegExp(
    `\\b(?:FROM|JOIN|UPDATE|INTO|DELETE FROM)\\s+[\\x60"]?(?:${tables})\\b`,
    'iu',
  );
  let count = 0;
  for await (const file of glob(`packages/${module}/src/**/*.ts`)) {
    expect(await readFile(file, 'utf8'), file).not.toMatch(pattern);
    count++;
  }
  expect(count).toBeGreaterThan(0);
});
