/** 用户明确指定的硬性条件。薪资按月薪人民币元计，空值和空数组均不设限制。 */
export interface PlatformListFilters {
  readonly blockedCompanies: readonly string[];
  readonly excludedTitleTerms: readonly string[];
  readonly recruitmentCategories: readonly ('internship' | 'campus' | 'social')[];
  readonly minMonthlySalary: number | null;
  readonly maxMonthlySalary: number | null;
}

/** 平台采集的非敏感搜索计划，不含简历或用户仓储。 */
export interface PlatformProfileSearchPlan {
  readonly profileVersionId: string;
  readonly keywords: readonly string[];
  readonly filters?: PlatformListFilters;
}

/** 搜索条件派生由匹配模块提供，招聘模块只消费已经形成的计划。 */
export interface PlatformProfileSearchPlanProvider {
  plan(): PlatformProfileSearchPlan;
}
