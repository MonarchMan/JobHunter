import { webPagination } from '@jobhunter/common/web-contracts';
import {
  webJobPageSchema,
  webJobQuerySchema,
  type WebJobPage,
  type WebJobQuery,
} from '@jobhunter/matching/contracts/web';
import type { JobQueryReader } from '@jobhunter/recruitment/contracts/job-query';
import type { CompanyId } from '@jobhunter/common/domain';

/** 将职位查询服务适配为 Web 分页契约。 */
export class WebJobQueryService {
  readonly #jobs: JobQueryReader;
  readonly #officialCompanyIds: (() => readonly CompanyId[]) | undefined;

  public constructor(jobs: JobQueryReader, officialCompanyIds?: () => readonly CompanyId[]) {
    this.#jobs = jobs;
    this.#officialCompanyIds = officialCompanyIds;
  }

  /** 返回 Web 页面所需的职位列表和下一页游标。 */
  public list(input: WebJobQuery): WebJobPage {
    const query = webJobQuerySchema.parse(input);
    const companyIds = query.sourceKind === 'official' ? this.#officialCompanyIds?.() : undefined;
    const pageSize = query.limit ?? query.pageSize;
    // 1、全部行业插件停用时官网列表为空；平台职位不使用行业公司范围。
    if (companyIds?.length === 0) {
      const pagination = webPagination(0, query.page, pageSize);
      return webJobPageSchema.parse({
        items: [],
        nextCursor: null,
        page: pagination,
        hasPreviousPage: pagination.current > 1,
        hasNextPage: false,
      });
    }
    const page = this.#jobs.list({
      sourceKind: query.sourceKind,
      ...(query.sourceSlug ? { sourceSlug: query.sourceSlug } : {}),
      ...(query.taskId ? { taskId: query.taskId } : {}),
      ...(query.sourceKind === 'platform' && query.providerKey
        ? { providerKey: query.providerKey }
        : {}),
      sort: query.sort,
      ...(query.direction ? { direction: query.direction } : {}),
      page: query.page,
      pageSize,
      ...(query.search ? { search: query.search } : {}),
      ...(companyIds ? { companyIds } : {}),
      ...(query.companies ? { companies: query.companies } : {}),
      ...(query.statuses ? { statuses: query.statuses } : {}),
      ...(query.locations ? { locations: query.locations } : {}),
      ...(query.jobSubfamilies ? { jobSubfamilies: query.jobSubfamilies } : {}),
      ...(query.recruitmentCategory === 'all'
        ? {}
        : { recruitmentCategory: query.recruitmentCategory }),
      ...(query.minimumScore === undefined ? {} : { minimumScore: query.minimumScore }),
      ...(query.profileVersionId ? { profileVersionId: query.profileVersionId } : {}),
      ...(query.cursor ? { cursor: query.cursor } : {}),
    });
    const pagination = webPagination(
      page.total ?? page.items.length,
      page.page ?? query.page,
      page.pageSize ?? pageSize,
    );
    return webJobPageSchema.parse({
      items: page.items.map((job) => ({
        ...job,
        publishedAt: job.publishedAt === null ? null : new Date(job.publishedAt).toISOString(),
        updatedAt: new Date(job.updatedAt).toISOString(),
      })),
      nextCursor: page.nextCursor,
      page: pagination,
      hasPreviousPage: pagination.current > 1,
      hasNextPage:
        page.total === undefined
          ? page.nextCursor !== null
          : pagination.current < pagination.totalPages,
    });
  }
}
