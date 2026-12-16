import { describe, expect, it } from 'vitest';
import { ProfileJobIntakePolicy } from '@jobhunter/matching/profile-job-intake-policy';

describe('ProfileJobIntakePolicy', () => {
  it('按当前目标归并岗位族，画像变更后不沿用上一次范围', () => {
    let roles = ['大模型算法', '大模型应用开发'];
    const policy = new ProfileJobIntakePolicy({ currentTargetRoles: () => roles });
    expect(policy.allowedJobFamilies()).toEqual(['研发']);
    expect(policy.accepts({ jobFamily: '研发' })).toBe(true);
    expect(policy.accepts({ jobFamily: '产品' })).toBe(false);
    roles = ['产品经理'];
    expect(policy.allowedJobFamilies()).toEqual(['产品']);
    expect(policy.accepts({ jobFamily: '研发' })).toBe(false);
  });

  it('没有明确的目标岗位时不接收职位', () => {
    const policy = new ProfileJobIntakePolicy({ currentTargetRoles: () => [] });
    expect(policy.allowedJobFamilies()).toEqual([]);
    expect(policy.isReady()).toBe(false);
    expect(policy.accepts({ jobFamily: '研发' })).toBe(false);
  });
});
