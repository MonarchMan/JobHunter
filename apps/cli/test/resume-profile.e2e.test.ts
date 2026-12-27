import './fixtures/command-tasks.js';
import { commandDatabase, seedProfile } from './fixtures/database.js';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { command } from './fixtures/cli.js';
describe('resume and profile commands', () => {
  it('imports a synthetic JPEG without exposing content and versions manual profile changes', async () => {
    const { dataRoot, client } = await commandDatabase();
    const resumePath = path.join(dataRoot, 'synthetic-resume.jpeg');
    // 1、只提供可识别的 JPEG 签名，避免依赖个人简历或本地文档目录。
    await writeFile(resumePath, new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9]));
    const imported = await command(dataRoot, ['resume', 'import', resumePath]);
    expect(imported.exitCode).toBe(4);
    expect(imported.stderr).toContain('等待任务');
    const serialized = JSON.stringify(imported.body);
    expect(serialized).not.toContain('extractedText');
    expect(serialized).not.toContain(resumePath);
    const result = imported.body as {
      readonly data: {
        readonly document: { readonly id: string; readonly parseStatus: string };
        readonly profileId: string;
        readonly task: { readonly id: string; readonly status: string };
      };
    };
    expect(result.data.document.parseStatus).toBe('needs_ocr');
    expect(result.data.task.status).toBe('pending');

    const duplicate = await command(dataRoot, ['resume', 'import', resumePath]);
    expect(duplicate.body).toMatchObject({ ok: true, data: { deduplicated: true } });

    seedProfile(client, {
      profileId: result.data.profileId,
      resumeDocumentId: result.data.document.id,
    });
    expect(
      (await command(dataRoot, ['profile', 'show', result.data.profileId])).body,
    ).toMatchObject({
      ok: true,
      data: { version: { versionNo: 1, effective: { preferences: { locations: ['深圳'] } } } },
    });

    expect(
      (
        await command(dataRoot, [
          'profile',
          'set',
          result.data.profileId,
          '/preferences/locations',
          '["北京","上海"]',
        ])
      ).body,
    ).toMatchObject({ data: { version: { versionNo: 2 } } });
    const history = await command(dataRoot, ['profile', 'history', result.data.profileId]);
    expect(history.body).toMatchObject({
      data: { versions: [{ version: { versionNo: 2 } }, { version: { versionNo: 1 } }] },
    });
  }, 90_000);
});
