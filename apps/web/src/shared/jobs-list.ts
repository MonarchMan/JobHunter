import type { WebJobListItem, WebJobQuery } from '@jobhunter/matching/contracts/web';
import type { WebPagination } from '@jobhunter/common/web-contracts';

/** 筛选入口只接收可序列化的展示快照，不引用查询、仓储或整个职位列表。 */
export interface JobsFilterFields {
  readonly formKey: string;
  readonly source: 'official' | 'platform';
  readonly provider: string;
  readonly values: Readonly<
    Record<string, string> & {
      category: string;
      sort: string;
      direction: string;
      profile: string;
    }
  >;
  readonly profiles: readonly { readonly value: string; readonly label: string }[];
  readonly subfamilies: readonly string[];
  readonly companies: readonly string[];
  readonly clearHref: string;
}

/** 只传输表格实际使用的标量，使相同职位跨查询仍能按展示值复用。 */
export type JobRowData = Pick<
  WebJobListItem,
  'id' | 'title' | 'companyName' | 'department' | 'status' | 'score' | 'detailUrl' | 'applyUrl'
> & { location: string; date: string | null; dateText: string };

/** 条件、列表与页码在同一个读取时点返回。 */
export interface JobsPageData extends Omit<JobsFilterFields, 'source' | 'provider'> {
  search: string;
  generatedAt: number;
  hasFilters: boolean;
  sourcesHref: string;
  remember: boolean;
  query: WebJobQuery;
  page: WebPagination;
  rows: readonly JobRowData[];
}
