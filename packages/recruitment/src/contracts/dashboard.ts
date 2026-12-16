/** 招聘模块拥有的首页计数与来源状态。 */
export interface RecruitmentDashboardSnapshot {
  readonly activeJobs: number;
  readonly sources: { readonly healthy: number; readonly total: number };
  readonly latestSync: {
    readonly sourceName: string;
    readonly status: string;
    readonly finishedAt: string;
  } | null;
}

/** 推荐卡片入选后才读取的展示字段。 */
export interface DashboardJobDisplay {
  readonly id: string;
  readonly companyName: string;
  readonly title: string;
  readonly locations: readonly string[];
  readonly publishedAt: number | null;
}

/** 所有者边界内统一读取招聘快照，供入口聚合展示。 */
export interface RecruitmentDashboardReader {
  snapshot(): RecruitmentDashboardSnapshot;
  /** 供同库匹配投影只读关联的固定职位关系，包含当前内容身份、状态、时间及稳定顺序。 */
  readonly jobFactsSql: string;
  /** 仅加载最终入选职位的公司、标题、地点与发布时间。 */
  displayJobs(ids: readonly string[]): DashboardJobDisplay[];
}
