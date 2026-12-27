import { SqliteProfileDerivedDataManager } from '@jobhunter/matching/persistence/profile-derived-data-manager';
import { SqliteAgentRunCleanup } from '@jobhunter/common/persistence/agent-run-cleanup';
import { access } from 'node:fs/promises';
import { ResumeDeletionConfirmationError, ResumeDeletionService } from '@jobhunter/user/profile';
import { testDatabase } from '../fixtures/database.js';
import type { SqliteDatabaseHandle } from '@jobhunter/common/persistence/connection';
import { describe, expect, it, vi } from 'vitest';
import { utcInstant } from '@jobhunter/common/domain';
import { SqliteArtifactStore } from '@jobhunter/user/persistence/artifact-store';
import { SqliteResumeDeletionRepository } from '@jobhunter/user/persistence/resume-deletion-repository';
/** 画像共享同一 Agent 结果，删除任一简历时都必须重新核对完整影响范围。 */
function linkProfile(handle: SqliteDatabaseHandle, key: string, documentId: string): void {
  const profileId = 'profile-' + key;
  const versionId = 'version-' + key;
  handle.client
    .prepare(
      'INSERT INTO candidate_profiles (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)',
    )
    .run(profileId, profileId);
  handle.client
    .prepare(
      `INSERT INTO profile_versions
 (id,profile_id,version_no,resume_file_id,agent_run_id,content_hash,is_current,created_at)
 VALUES (?, ?, 1, ?, 'shared-agent-run', ?, 1, 1)`,
    )
    .run(versionId, profileId, documentId, profileId + '-hash');
}
async function setup(): Promise<{
  readonly repository: SqliteResumeDeletionRepository;
  readonly artifacts: SqliteArtifactStore;
  readonly handle: SqliteDatabaseHandle;
  readonly service: ResumeDeletionService;
  readonly originalPaths: readonly string[];
  readonly entityIds: readonly string[];
}> {
  const handle = await testDatabase();
  const artifacts = new SqliteArtifactStore(handle.client, handle.path);
  const put = (
    id: string,
    kind: 'resume' | 'resume_avatar' | 'export',
    mediaType: string,
    content: string | Uint8Array,
    at: number,
  ): ReturnType<typeof artifacts.put> =>
    artifacts.put({
      id,
      kind,
      mediaType,
      content: typeof content === 'string' ? new TextEncoder().encode(content) : content,
      createdAt: utcInstant(at),
      logicalFile: 'new',
    });
  const first = await put('document-one', 'resume', 'text/plain', 'first redacted resume body', 1);
  const second = await put(
    'document-two',
    'resume',
    'text/plain',
    'second redacted resume body',
    2,
  );
  const avatar = await put(
    'draft-avatar',
    'resume_avatar',
    'image/png',
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]),
    3,
  );
  const exportInput = await put(
    'draft-export-input',
    'export',
    'text/html',
    '<html>resume export input</html>',
    4,
  );
  const exportOutput = await put(
    'draft-export-output',
    'export',
    'application/pdf',
    'redacted pdf output',
    5,
  );
  handle.client.exec(`
 UPDATE files SET state='parsed' WHERE kind='resume';
 UPDATE file_entity_mappings SET parser_version='utf8@1',parse_status='parsed',extracted_text=file_id || ' redacted extracted text'
 WHERE file_id IN ('document-one','document-two')`);
  handle.client
    .prepare(
      `INSERT INTO agent_runs
       (id, agent_key, definition_hash, model_config_hash, input_hash,
        cache_key, status, output_json, cost_currency, pricing_version, started_at, finished_at)
       VALUES ('shared-agent-run', 'resume-profile', 'definition', ?, ?, 'shared-cache',
               'succeeded', '{"redacted":true}', 'USD', 'test', 1, 2)`,
    )
    .run('a'.repeat(64), 'b'.repeat(64));

  linkProfile(handle, 'one', 'document-one');
  linkProfile(handle, 'two', 'document-two');
  handle.client
    .prepare(
      `INSERT INTO resume_template_drafts
     (id, profile_id, template_key, template_version, source_profile_version_id,
      content_json, avatar_file_id, avatar_file_version, revision, created_at, updated_at)
     VALUES ('draft-one', 'profile-one', 'technical-blueprint', 1, 'version-one',
      '{}', ?, ?, 0, 1, 1)`,
    )
    .run(avatar.id, avatar.versionNo);
  handle.client
    .prepare(
      `INSERT INTO resume_export_requests
     (id, draft_id, format, draft_revision, input_file_id, input_file_version,
      output_file_id, output_file_version, status, file_name, expires_at, created_at, updated_at)
     VALUES ('export-one', 'draft-one', 'pdf', 0, ?, ?, ?, ?, 'succeeded',
      'resume.pdf', 9999999999999, 1, 1)`,
    )
    .run(exportInput.id, exportInput.versionNo, exportOutput.id, exportOutput.versionNo);
  const repository = new SqliteResumeDeletionRepository(
    handle.client,
    new SqliteProfileDerivedDataManager(handle.client),
    new SqliteAgentRunCleanup(handle.client),
  );
  const files = [first, second, avatar, exportInput, exportOutput];
  return {
    handle,
    artifacts,
    repository,
    service: new ResumeDeletionService({
      repository,
      artifacts,
      clock: { now: () => utcInstant(1_800_000_000_000) },
    }),
    originalPaths: files.map((file) => artifacts.resolve(file.relativePath)),
    entityIds: files.map((file) => file.entityId),
  };
}
describe('resume sensitive-data deletion', () => {
  it('核对共享引用和确认摘要，确认后清理敏感文件与关系，审计记录只保留汇总', async () => {
    const { handle, service, originalPaths } = await setup();
    const preview = service.preview('document-one');
    expect(preview.counts).toEqual({
      profiles: 2,
      profileVersions: 2,
      resumeDocuments: 2,
      matchResults: 0,
      agentRuns: 1,
      artifacts: 5,
      resumeDrafts: 1,
      resumeExports: 1,
    });
    expect(preview.snapshot.profileIds).toEqual(['profile-one', 'profile-two']);
    await expect(
      service.deleteConfirmed({
        resumeDocumentId: 'document-one',
        expectedImpactHash: '0'.repeat(64),
      }),
    ).rejects.toBeInstanceOf(ResumeDeletionConfirmationError);
    expect(handle.client.prepare('SELECT count(*) FROM candidate_profiles').pluck().get()).toBe(2);
    await expect(access(originalPaths[0] ?? '')).resolves.toBeUndefined();
    const result = await service.deleteConfirmed({
      resumeDocumentId: 'document-one',
      expectedImpactHash: preview.impactHash,
    });

    expect(result.pendingArtifactPurgeIds).toEqual([]);
    for (const table of [
      'candidate_profiles',
      'profile_versions',
      'agent_runs',
      'resume_template_drafts',
      'resume_export_requests',
      'files',
      'entities',
    ]) {
      expect(handle.client.prepare(`SELECT count(*) FROM ${table}`).pluck().get()).toBe(0);
    }
    for (const originalPath of originalPaths) {
      await expect(access(originalPath)).rejects.toMatchObject({ code: 'ENOENT' });
    }
    const audit = handle.client
      .prepare("SELECT * FROM events WHERE stream_type='operation'")
      .get() as { payload_json: string };
    expect(audit).toMatchObject({
      event_type: 'resume.deleted',
      stream_id: preview.impactHash,
      occurred_at: 1_800_000_000_000,
    });
    expect(JSON.parse(audit.payload_json)).toEqual({ counts: result.deleted });
    const serializedAudit = JSON.stringify(audit);
    for (const sensitive of [
      'document-one',
      'profile-one',
      'first redacted resume body',
      'redacted extracted text',
    ]) {
      expect(serializedAudit).not.toContain(sensitive);
    }
  });

  it('keeps a tombstone after purge failure and supports an idempotent purge retry', async () => {
    const { handle, service, entityIds, artifacts } = await setup();
    vi.spyOn(artifacts, 'purgeQuarantined').mockRejectedValueOnce(
      new Error('Injected purge failure.'),
    );
    const preview = service.preview('document-one');
    const result = await service.deleteConfirmed({
      resumeDocumentId: 'document-one',
      expectedImpactHash: preview.impactHash,
    });
    expect(result.pendingArtifactPurgeIds).toHaveLength(1);
    const pendingEntityId = result.pendingArtifactPurgeIds[0] ?? '';
    expect(entityIds).toContain(pendingEntityId);
    expect(
      handle.client
        .prepare('SELECT deleted_at, relative_path FROM entities WHERE id = ?')
        .get(pendingEntityId),
    ).toMatchObject({ deleted_at: 1_800_000_000_000 });

    await expect(service.retryArtifactPurge(pendingEntityId)).resolves.toBe('purged');
    await expect(service.retryArtifactPurge(pendingEntityId)).resolves.toBe('already_purged');
    expect(handle.client.prepare('SELECT count(*) FROM entities').pluck().get()).toBe(0);
  });

  it('restores quarantined files when the database impact changes before commit', async () => {
    const { handle, service, repository, originalPaths } = await setup();
    const apply = repository.applyConfirmedDeletion.bind(repository);
    vi.spyOn(repository, 'applyConfirmedDeletion').mockImplementationOnce((input) => {
      linkProfile(handle, 'three', 'document-one');
      apply(input);
    });
    const preview = service.preview('document-one');

    await expect(
      service.deleteConfirmed({
        resumeDocumentId: 'document-one',
        expectedImpactHash: preview.impactHash,
      }),
    ).rejects.toThrow(/impact changed/);
    for (const originalPath of originalPaths) {
      await expect(access(originalPath)).resolves.toBeUndefined();
    }
    expect(
      handle.client.prepare('SELECT count(*) FROM entities WHERE deleted_at IS NULL').pluck().get(),
    ).toBe(5);
    expect(
      handle.client.prepare("SELECT count(*) FROM files WHERE kind = 'resume'").pluck().get(),
    ).toBe(2);
    expect(
      handle.client
        .prepare("SELECT count(*) FROM events WHERE stream_type = 'operation'")
        .pluck()
        .get(),
    ).toBe(0);
  });
});
