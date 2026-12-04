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
