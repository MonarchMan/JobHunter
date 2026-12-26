import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseCandidateProfile } from '@jobhunter/user/domain';
import { ProfileVersionConflictError } from '@jobhunter/user/profile';
import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { parseId } from '@jobhunter/common/domain';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { describe, expect, it, vi } from 'vitest';
import { POST } from '../app/api/profile/resume/route.js';
import * as picker from '../src/server/project-folders.js';
import * as runtime from '../src/server/container.js';
import { createLocalWebContainer } from '../src/server/container.js';

const initialProfile = parseCandidateProfile({
  targetRoles: ['Agent 开发工程师'],
  preferences: {
    locations: ['北京'],
    companySizes: ['large'],
    employmentTypes: ['全职'],
    excludedTerms: [],
    remoteAccepted: null,
  },
  education: [],
  workExperience: [
    {
      organization: '示例科技',
      title: '研发实习生',
      startDate: '2025-01-01',
      endDate: '2025-06-30',
      highlights: ['开发任务重试功能'],
      evidence: [{ source: 'resume', quote: '任务重试' }],
    },
  ],
  projects: [
    {
      name: '任务调度系统',
      role: '后端开发',
      startDate: '2025-02-01',
      endDate: '2025-05-31',
      highlights: ['降低失败任务人工处理成本'],
      evidence: [{ source: 'resume', quote: '失败任务处理' }],
    },
  ],
  skills: [
    {
      name: 'TypeScript',
      level: 'proficient',
      evidence: [{ source: 'resume', quote: 'TypeScript' }],
    },
  ],
  domains: ['大模型应用'],
  yearsOfExperience: 3,
  managementExperience: false,
});

function seedProfile(dataRoot: string): void {
  const database = openSqliteDatabase({ dataRoot });
  try {
    database.client
      .prepare(
        `INSERT INTO candidate_profiles (id, name, created_at, updated_at)
         VALUES ('018f0000-0000-7000-8000-000000000601', 'Agent 求职画像', 1, 1)`,
      )
      .run();
    database.client
      .prepare(
        `WITH profile_input (id, profile_id, version_no, profile_json, content_hash, is_current, created_at) AS (VALUES ('018f0000-0000-7000-8000-000000000602', '018f0000-0000-7000-8000-000000000601', 1, ?, ?, 1, 1))
INSERT INTO profile_versions (id,profile_id,version_no,content_hash,is_current,created_at,matching_constraints_json,basic_info_json,target_roles_json,intended_roles_json,preferences_json,education_json,work_experience_json,projects_json,works_json,competitions_json,certificates_json,languages_json,professional_skills,self_evaluation,skills_json,domains_json,years_of_experience,management_experience)
SELECT id,profile_id,version_no,content_hash,is_current,created_at,COALESCE(json_extract(profile_json,'$.matchingConstraints'),'{}'),COALESCE(json_extract(profile_json,'$.basicInfo'),'{}'),COALESCE(json_extract(profile_json,'$.targetRoles'),'[]'),COALESCE(json_extract(profile_json,'$.intendedRoles'),'[]'),COALESCE(json_extract(profile_json,'$.preferences'),'{}'),COALESCE(json_extract(profile_json,'$.education'),'[]'),COALESCE(json_extract(profile_json,'$.workExperience'),'[]'),COALESCE(json_extract(profile_json,'$.projects'),'[]'),COALESCE(json_extract(profile_json,'$.works'),'[]'),COALESCE(json_extract(profile_json,'$.competitions'),'[]'),COALESCE(json_extract(profile_json,'$.certificates'),'[]'),COALESCE(json_extract(profile_json,'$.languages'),'[]'),json_extract(profile_json,'$.professionalSkills'),json_extract(profile_json,'$.selfEvaluation'),COALESCE(json_extract(profile_json,'$.skills'),'[]'),COALESCE(json_extract(profile_json,'$.domains'),'[]'),json_extract(profile_json,'$.yearsOfExperience'),json_extract(profile_json,'$.managementExperience') FROM profile_input`,
      )
      .run(JSON.stringify(initialProfile), '0'.repeat(64));
  } finally {
    database.close();
  }
}

describe('Web profile management', () => {
  it('预热简历选择器需要同源凭据，不能打开窗口或装配导入服务', async () => {
    const prepare = vi.spyOn(picker, 'prepareResumeDialog').mockImplementation(() => undefined);
    const choose = vi.spyOn(picker, 'chooseResumePath').mockResolvedValue(null);
    const runtimeAccess = vi.spyOn(runtime, 'getWebMutationContainer');
    const origin = 'http://127.0.0.1:3210';
    const url = origin + '/api/profile/resume?prepare=1';
    try {
      expect((await POST(new Request(url, { method: 'POST' }))).status).toBe(403);
      expect(prepare).not.toHaveBeenCalled();
      const headers = { origin, cookie: 'jobhunter_csrf=test', 'x-jobhunter-csrf': 'test' };
      expect((await POST(new Request(url, { method: 'POST', headers }))).status).toBe(204);
      expect(prepare).toHaveBeenCalledOnce();
      expect(choose).not.toHaveBeenCalled();
      expect(runtimeAccess).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('仅个人资料版本可见首次导入位置，移动、重复导入和手动修订不改变来源', async () => {
    const root = await createTemporaryDataRoot('jobhunter-resume-source-');
    const original = join(root.path, '原始文件.jpg');
    const moved = join(root.path, '改名后.jpg');
    const profileId = '018f0000-0000-7000-8000-000000000601';
    const origin = 'http://127.0.0.1:3210';
    const url = origin + '/api/profile/resume';
    const headers = { origin, cookie: 'jobhunter_csrf=test', 'x-jobhunter-csrf': 'test' };
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    try {
      seedProfile(root.path);
      await writeFile(original, jpeg);
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }));
      try {
        const choose = vi.spyOn(picker, 'chooseResumePath').mockResolvedValue(original);
        vi.spyOn(runtime, 'getWebMutationContainer').mockResolvedValue(container);
        // 1、只替代系统对话框，验证实际选择、移动后确认及重复提交保护。
        const pickUrl = url + '?pick=1';
        expect((await POST(new Request(pickUrl, { method: 'POST' }))).status).toBe(403);
        expect(choose).not.toHaveBeenCalled();
        const pick = await POST(new Request(pickUrl, { method: 'POST', headers }));
        expect(pick.headers.get('Cache-Control')).toBe('no-store');
        const selected = (await pick.json()) as { data: { id: string; name: string } };
        expect(selected.data.name).toBe('原始文件.jpg');
        expect(JSON.stringify(selected)).not.toContain(root.path);
        await rename(original, moved);
        const body = new FormData();
        body.set('selectionId', selected.data.id);
        body.set('profileId', profileId);
        const submit = (): Promise<Response> =>
          POST(new Request(url, { method: 'POST', headers, body }));
        const submission = await submit();
        expect(submission.status).toBe(202);
        expect(await submission.text()).not.toContain(original);
        expect((await submit()).status).toBe(400);
        const replay = await container.services.resumes.import({
          path: moved,
          profileId,
          signal: new AbortController().signal,
        });
        expect(replay.deduplicated).toBe(true);
        expect(JSON.stringify(replay)).not.toContain(root.path);

        // 2、浏览器上传只取文件名。网页构造的路径字段不能决定读取或展示位置。
        body.delete('selectionId');
        const upload = new Blob([jpeg.slice(0, -2), 'second', jpeg.slice(-2)], {
          type: 'image/jpeg',
        });
        body.set('file', upload, '上传简历.jpg');
        body.set('importLocation', moved);
        expect((await submit()).status).toBe(202);
        const database = openSqliteDatabase({ dataRoot: root.path });
        try {
          expect(
            database.client
              .prepare(
                "SELECT json_extract(properties_json, '$.importLocation') FROM files WHERE kind='resume'",
              )
              .pluck()
              .all(),
          ).toEqual(expect.arrayContaining([original, '上传简历.jpg']));
          // 3、给合成画像关联已导入的简历，不启动 OCR 或模型。
          database.client
            .prepare('UPDATE profile_versions SET resume_file_id=? WHERE profile_id=?')
            .run(replay.document.id, profileId);
        } finally {
          database.close();
        }
        const profiles = container.services.webProfiles;
        const initial = profiles.get(profileId);
        const edited = profiles.mutate({
          kind: 'set',
          profileId,
          expectedVersionId: initial.current.id,
          pointer: '/selfEvaluation',
          value: '更新自我评价',
        });
        expect(profiles.resumeSources(profileId)).toEqual(
          new Map([
            [initial.current.id, original],
            [edited.current.id, original],
          ]),
        );
        expect(JSON.stringify(edited)).not.toContain(original);
      } finally {
        vi.restoreAllMocks();
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('keeps a profile without an extracted version visible in profile summaries', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-profile-pending-');
    try {
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }));
      try {
        await container.services.resumes.importBytes({
          bytes: new TextEncoder().encode(
            '候选人\n目标岗位：大模型算法工程师\n教育背景：计算机科学硕士。\n项目经历：负责大模型训练、评测和部署，完成多项性能优化。',
          ),
          signal: new AbortController().signal,
        });
        expect(container.services.webProfiles.list()).toMatchObject([
          { name: '默认候选人画像', currentVersionId: null },
        ]);
      } finally {
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('queues selected resume sections without changing the current profile version', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-profile-polish-');
    try {
      seedProfile(root.path);
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }));
      try {
        const profileId = '018f0000-0000-7000-8000-000000000601';
        const sourceVersionId = '018f0000-0000-7000-8000-000000000602';
        expect(() =>
          container.services.resumePolish.enqueue({
            profileId,
            sourceVersionId,
            sections: [],
            idempotencyToken: 'empty-selection',
          }),
        ).toThrow(/至少选择/);
        const accepted = container.services.resumePolish.enqueue({
          profileId,
          sourceVersionId,
          sections: ['projects'],
          idempotencyToken: 'polish-request-one',
        });
        expect(accepted).toMatchObject({
          task: { status: 'pending', deduplicated: false },
        });
        expect(accepted.task.statusUrl).toContain('/api/profile/polish?task=');
        expect(
          container.services.tasks.get(parseId(accepted.task.taskId, 'Task'))?.payload,
        ).toMatchObject({ sections: ['projects'], sourceVersionId });
        expect(container.services.webProfiles.get(profileId).current.id).toBe(sourceVersionId);
        expect(
          container.services.resumePolish.status(accepted.task.taskId, accepted.suggestionId),
        ).toMatchObject({ status: 'pending', suggestion: null });

        const duplicate = container.services.resumePolish.enqueue({
          profileId,
          sourceVersionId,
          sections: ['projects'],
          idempotencyToken: 'polish-request-one',
        });
        expect(duplicate.task.taskId).toBe(accepted.task.taskId);
        expect(duplicate.suggestionId).toBe(accepted.suggestionId);
        expect(duplicate.task.deduplicated).toBe(true);

        const cleared = container.services.webProfiles.mutate({
          kind: 'replace',
          profileId,
          expectedVersionId: sourceVersionId,
          profile: { ...initialProfile, targetRoles: [] },
        });
        expect(() =>
          container.services.resumePolish.enqueue({
            profileId,
            sourceVersionId: cleared.current.id,
            sections: ['projects'],
            idempotencyToken: 'missing-target-role',
          }),
        ).toThrow(/确认目标岗位/);
      } finally {
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('versions corrections and preferences with optimistic concurrency', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-profile-');
    try {
      seedProfile(root.path);
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }));
      try {
        const profileId = '018f0000-0000-7000-8000-000000000601';
        const original = container.services.webProfiles.get(profileId);
        expect(original).toMatchObject({
          profile: { name: 'Agent 求职画像' },
          current: {
            versionNumber: 1,
            effective: { preferences: { locations: ['北京'] } },
            isCandidate: false,
          },
        });

        const preferences = container.services.webProfiles.mutate({
          kind: 'preferences',
          profileId,
          expectedVersionId: original.current.id,
          preferences: {
            ...original.current.effective.preferences,
            locations: ['上海', '杭州'],
            remoteAccepted: true,
            platformFilters: {
              blockedCompanies: ['已屏蔽企业'],
              excludedTitleTerms: ['外包'],
              recruitmentCategories: ['campus'],
              minMonthlySalary: 8000,
              maxMonthlySalary: null,
            },
          },
        });
        expect(preferences.current).toMatchObject({
          versionNumber: 2,
          effective: { preferences: { locations: ['上海', '杭州'], remoteAccepted: true } },
        });
        expect(preferences.current).not.toHaveProperty('extracted');
        const persisted = container.services.webProfiles.get(profileId).current.effective;
        expect(persisted.preferences.platformFilters?.blockedCompanies).toEqual(['已屏蔽企业']);

        // 编辑器清空时使用完整空值覆盖上一版本，不能把被清除的规则合并回来。
        const cleared = {
          blockedCompanies: [],
          excludedTitleTerms: [],
          recruitmentCategories: [],
          minMonthlySalary: null,
          maxMonthlySalary: null,
        };
        const replaced = container.services.webProfiles.mutate({
          kind: 'replace',
          profileId,
          expectedVersionId: preferences.current.id,
          profile: {
            ...preferences.current.effective,
            preferences: { ...persisted.preferences, platformFilters: cleared },
            basicInfo: {
              name: '候选人',
              phone: '13800000000',
              email: 'candidate@example.com',
              location: '上海',
              website: 'https://example.com',
            },
            works: [{ name: 'Agent 作品', description: '在线演示', url: 'https://example.com' }],
            competitions: [{ name: '创新竞赛', award: '一等奖', date: '2026-06' }],
            certificates: [{ name: '云计算证书', issuer: '测试机构', date: '2026-05' }],
            languages: [{ name: '英语', proficiency: 'CET-6' }],
            professionalSkills: '熟练使用 TypeScript 与 React。',
            selfEvaluation: '重视交付质量。',
          },
        });
        expect(replaced.current).toMatchObject({
          versionNumber: 3,
          effective: {
            basicInfo: { name: '候选人' },
            works: [{ name: 'Agent 作品' }],
            languages: [{ name: '英语', proficiency: 'CET-6' }],
            professionalSkills: '熟练使用 TypeScript 与 React。',
            selfEvaluation: '重视交付质量。',
          },
        });

        expect(() =>
          container.services.webProfiles.mutate({
            kind: 'set',
            profileId,
            expectedVersionId: preferences.current.id,
            pointer: '/preferences/locations',
            value: ['北京'],
          }),
        ).toThrow(ProfileVersionConflictError);

        const corrected = container.services.webProfiles.mutate({
          kind: 'set',
          profileId,
          expectedVersionId: replaced.current.id,
          pointer: '/targetRoles',
          value: ['大模型应用工程师'],
        });
        expect(corrected.current.effective.targetRoles).toEqual(['大模型应用工程师']);
        expect(corrected.current.effective.preferences.platformFilters).toEqual(cleared);
        expect(corrected.current.effective.preferences.locations).toEqual(['上海', '杭州']);
        expect(corrected.versions.map((version) => version.versionNumber)).toEqual([4, 3, 2, 1]);
      } finally {
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });
});
