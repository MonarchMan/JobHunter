import {
  canonicalJobFamilies,
  normalizeJobTaxonomy,
  type CanonicalJobFamily,
  type NormalizedJob,
} from '@jobhunter/recruitment/contracts/domain';
import type { JobIntakePolicy } from '@jobhunter/recruitment/contracts/job-intake';
import type { TargetRoleReader } from '@jobhunter/user/contracts';

/** 根据候选人目标岗位族筛选同步职位。 */
export class ProfileJobIntakePolicy implements JobIntakePolicy {
  readonly #profiles: TargetRoleReader;

  public constructor(profiles: TargetRoleReader) {
    this.#profiles = profiles;
  }

  /** 执行应用组件对外暴露的操作。 */
  public allowedJobFamilies(): readonly CanonicalJobFamily[] {
    const families = new Set<CanonicalJobFamily>();
    for (const targetRole of this.#profiles.currentTargetRoles()) {
      const family = normalizeJobTaxonomy(targetRole).jobFamily;
      if (family !== '其他') families.add(family);
    }
    return canonicalJobFamilies.filter((family) => families.has(family));
  }

  /** 判断职位岗位族是否被当前简历目标接受。 */
  public accepts(job: Pick<NormalizedJob, 'jobFamily'>): boolean {
    return this.allowedJobFamilies().includes(
      job.jobFamily as (typeof canonicalJobFamilies)[number],
    );
  }

  /** 仅供一轮同步使用；下一轮从当前已确认画像重新取值。 */
  public snapshot(): JobIntakePolicy {
    const families = this.allowedJobFamilies();
    return {
      allowedJobFamilies: () => families,
      isReady: () => families.length > 0,
      accepts: (job) => families.some((family) => family === job.jobFamily),
    };
  }

  /** 执行应用组件对外暴露的操作。 */
  public isReady(): boolean {
    return this.allowedJobFamilies().length > 0;
  }
}
