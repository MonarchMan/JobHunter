import { SqliteProfileDerivedDataManager } from '@jobhunter/matching/persistence/profile-derived-data-manager';
import {
  CandidateProfileService,
  ProfileInspectionService,
  ProfileVersionConflictError,
} from '@jobhunter/user/profile';
import { testDatabase } from '../fixtures/database.js';

import { describe, expect, it } from 'vitest';
import type { CandidateProfileData } from '@jobhunter/user/domain';
import { makeCandidateProfile } from '@jobhunter/user/testing';
import { SystemIdGenerator } from '@jobhunter/common/domain';
import { testClock } from '../fixtures/tasks.js';
import { SqliteAgentRunStore } from '@jobhunter/common/persistence/agent-runs';
import { SqliteCandidateProfileRepository } from '@jobhunter/user/persistence';
const profile = makeCandidateProfile();
type ProfileVersion = ReturnType<CandidateProfileService['applyExtraction']>;
/** 准备一份已解析简历和一次提取记录，测试只指定各版本实际变化。 */
async function setup(): Promise<{
  handle: Awaited<ReturnType<typeof testDatabase>>;
  service: CandidateProfileService;
  repository: SqliteCandidateProfileRepository;
  profileId: ProfileVersion['profileId'];
  extract: (expected: ProfileVersion['id'] | null, data?: CandidateProfileData) => ProfileVersion;
}> {
  const handle = await testDatabase();
  handle.client.exec(`
      INSERT INTO entities
       (id, relative_path, media_type, sha256, byte_size, created_at, deleted_at)
       VALUES ('018f0000-0000-7000-8000-000000009001', 'artifacts/test',
               'text/plain', lower(hex(zeroblob(32))), 100, 1, NULL);
      INSERT INTO files
       (id, kind, name, state, revision, properties_json, created_at, updated_at)
       VALUES ('018f0000-0000-7000-8000-000000009002', 'resume', 'fixture-resume',
               'parsed', 0, '{}', 1, 1);
      INSERT INTO file_entity_mappings
       (file_id, entity_id, version_no, parser_version, parse_status, extracted_text,
        metadata_json, created_at)
       VALUES ('018f0000-0000-7000-8000-000000009002',
               '018f0000-0000-7000-8000-000000009001', 1, 'utf8@1', 'parsed',
               'TypeScript Agent RAG', '{}', 1);
      INSERT INTO agent_runs
       (id, agent_key, definition_hash, model_config_hash, input_hash,
        cache_key, status, output_json, error_category, error_summary, input_tokens,
        output_tokens, estimated_cost_micros, cost_currency, pricing_version,
        started_at, finished_at)
       VALUES ('018f0000-0000-7000-8000-000000009003', 'resume-profile', 'definition',
               lower(hex(zeroblob(32))), lower(hex(zeroblob(32))), 'profile-fixture', 'succeeded', '{}', NULL, NULL, 1, 1, 0, 'USD',
               'test', 1, 2);
`);
  const repository = new SqliteCandidateProfileRepository(
    handle.client,
    new SqliteProfileDerivedDataManager(handle.client),
  );
  const service = new CandidateProfileService({
    repository,
    clock: testClock(),
    ids: new SystemIdGenerator(),
  });
  const profileId = service.createProfile('候选人').id;
  const extract = (
    expectedCurrentVersionId: ProfileVersion['id'] | null,
    extracted: CandidateProfileData = profile,
  ): ProfileVersion =>
    service.applyExtraction({
      profileId,
      expectedCurrentVersionId,
      resumeDocumentId: '018f0000-0000-7000-8000-000000009002',
      agentRunId: '018f0000-0000-7000-8000-000000009003',
      extracted,
    });
  return { handle, service, repository, profileId, extract };
}
describe('candidate profile versioning', () => {
  it('preserves project identity through edits and ordering while ignoring model-supplied paths', async () => {
    const { service, profileId, extract } = await setup();
    const project = (name: string): CandidateProfileData['projects'][number] => ({
      name,
      role: null,
      startDate: null,
      endDate: null,
      highlights: ['开发'],
      evidence: [],
    });
    const first = extract(null, { ...profile, projects: [project('A'), project('B')] });
    const [a, b] = first.effective.projects;
    if (!a || !b) throw new Error('Expected two projects');
    const edited = service.applyManualCorrection({
      profileId,
      expectedCurrentVersionId: first.id,
      patch: {
        projects: [
          { ...b, local_path: '/local/b' },
          { ...a, name: '改名后的 A', local_path: '/local/a' },
        ],
      },
    });
    expect(edited.effective.projects.map((item) => item.id)).toEqual([b.id, a.id]);
    const extraction = extract(edited.id, {
      ...profile,
      projects: [
        { ...project('改名后的 A'), id: 'model-id', local_path: '/model/path' },
        project('B'),
      ],
    });
    expect(extraction.effective.projects.map((item) => item.id)).toEqual([a.id, b.id]);
    expect(extraction.effective.projects.map((item) => item.local_path)).toEqual([
      '/local/a',
      '/local/b',
    ]);
    const confirmed = service.confirmExtraction({
      profileId,
      candidateVersionId: extraction.id,
      expectedCurrentVersionId: edited.id,
      fields: ['projects'],
    });
    const cleared = service.applyManualCorrection({
      profileId,
      expectedCurrentVersionId: confirmed.id,
      patch: {
        projects: confirmed.effective.projects.map((item) => ({ ...item, local_path: null })),
      },
    });
    expect(cleared.effective.projects.every((item) => item.local_path === null)).toBe(true);
  });

  it('requires explicit field selection for re-extraction and rejects stale candidates', async () => {
    const { handle, service, repository, profileId, extract } = await setup();
    const first = extract(null);
    const corrected = service.applyManualCorrection({
      profileId,
      expectedCurrentVersionId: first.id,
      patch: {
        targetRoles: ['研发'],
        intendedRoles: ['算法工程师', 'Agent 开发工程师'],
        preferences: { ...first.effective.preferences, locations: ['上海'] },
      },
    });
    // 两字段独立往返 SQLite；人工意向不需要额外锁定即可跨重新提取保留。
    expect(repository.getCurrentVersion(profileId)).toMatchObject({
      effective: { targetRoles: ['研发'], intendedRoles: ['算法工程师', 'Agent 开发工程师'] },
    });
    const refreshed = extract(corrected.id, {
      ...profile,
      targetRoles: ['大模型算法'],
      preferences: { ...first.effective.preferences, locations: ['深圳'] },
      skills: [
        ...first.effective.skills,
        {
          name: 'Python',
          level: 'proficient',
          evidence: [{ source: 'resume', quote: 'Python 项目' }],
        },
      ],
    });
    expect(refreshed.versionNo).toBe(3);
    expect(refreshed.effective.preferences.locations).toEqual(['深圳']);
    expect(service.getCurrent(profileId)?.id).toBe(corrected.id);
    expect(refreshed.isCandidate).toBe(true);
    // 同步只读当前目标，忽略历史版本、待确认画像及人工意向岗位。
    expect(repository.currentTargetRoles()).toEqual(['研发']);
    expect(refreshed.effective.targetRoles).toEqual(['大模型算法']);
    expect(refreshed.effective.skills.map((skill) => skill.name)).toEqual(['Python']);
    const confirmed = service.confirmExtraction({
      profileId,
      candidateVersionId: refreshed.id,
      expectedCurrentVersionId: corrected.id,
      fields: ['skills'],
    });
    expect(confirmed.effective.preferences.locations).toEqual(['上海']);
    expect(confirmed.effective.targetRoles).toEqual(['研发']);
    expect(confirmed.effective.intendedRoles).toEqual(['算法工程师', 'Agent 开发工程师']);
    expect(confirmed.effective.skills).toHaveLength(1);
    expect(() =>
      service.confirmExtraction({
        profileId,
        candidateVersionId: refreshed.id,
        expectedCurrentVersionId: confirmed.id,
        fields: ['skills'],
      }),
    ).toThrow(ProfileVersionConflictError);
    const inspected = new ProfileInspectionService({
      profiles: repository,
      agentRuns: new SqliteAgentRunStore(handle.client),
    }).current(profileId);
    expect(inspected).toMatchObject({
      version: {
        id: confirmed.id,
        effective: confirmed.effective,
        resumeDocumentId: '018f0000-0000-7000-8000-000000009002',
      },
      extractionAgent: {
        key: 'resume-profile',
        definitionHash: 'definition',
      },
    });
  });

  it('retains only the latest five profile versions without reusing version numbers', async () => {
    const { service, profileId, extract, handle } = await setup();
    let current = extract(null);
    for (const location of ['上海', '杭州', '深圳', '广州', '成都', '南京']) {
      current = service.updatePreferences({
        profileId,
        expectedCurrentVersionId: current.id,
        preferences: { ...current.effective.preferences, locations: [location] },
      });
    }

    expect(current.versionNo).toBe(7);
    expect(service.history(profileId).map((version) => version.versionNo)).toEqual([7, 6, 5, 4, 3]);
    expect(handle.client.prepare('SELECT count(*) FROM profile_versions').pluck().get()).toBe(5);
  });
});
