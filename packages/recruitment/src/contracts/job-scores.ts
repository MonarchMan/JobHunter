import type { ProfileVersionId } from '@jobhunter/common/domain';

/** 适配器组合的只读评分关系；仅含内容身份和最高分，参数不得拼入 SQL。 */
export interface JobScoreRelation {
  readonly sql: string;
  readonly parameters: readonly string[];
}

/** 招聘持久化查询需要的只读评分端口，由入口注入匹配模块实现。 */
export interface JobScoreSnapshotReader {
  /** 仅查询指定内容集合的评分；空集合返回空，禁止省略范围而加载全部评分。 */
  scores(
    profileVersionId: ProfileVersionId,
    contentIds: readonly string[],
  ): readonly {
    readonly jobRevisionId: string;
    readonly totalScore: number;
  }[];
  /** 供同库 SQLite 适配器关联及分页的可信只读关系，不在应用层物化候选评分。 */
  relation(profileVersionId: ProfileVersionId): JobScoreRelation;
}
