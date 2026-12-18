import type { CanonicalJobFamily, NormalizedJob } from '@jobhunter/recruitment/domain';

/** 招聘同步使用的岗位范围判定端口；实现由入口注入，不读取个人资料表。 */
export interface JobIntakePolicy {
  /** 单次同步冻结目标，避免逐职位读取画像或在同一批次混合两套规则。 */
  snapshot?(): JobIntakePolicy;
  allowedJobFamilies(): readonly CanonicalJobFamily[];
  isReady(): boolean;
  accepts(job: Pick<NormalizedJob, 'jobFamily'>): boolean;
}
