import { platformProviderKeys } from '@jobhunter/recruitment/contracts/platform';
import { currentJobContentSql } from './current-job-sql.js';
import { taskJobIdsSql } from './task-job-ids-sql.js';
import type {
  CompanyLookupRepository,
  CompanySummary,
  JobDetail,
  JobListItem,
  JobQueryFilter,
  JobQueryPage,
  JobQueryRepository,
} from '../ports/job-query.js';
import type { JobScoreSnapshotReader } from '../contracts/job-scores.js';
import { parseId, utcInstant } from '@jobhunter/common/domain';
import type Database from 'better-sqlite3';
import { z } from 'zod';

const id = z.uuidv7();
const locationsSchema = z.array(z.string());
const scoreSchema = z.number().min(0).max(100).nullable();
const filterSchema = z
  .object({
    sourceKind: z.enum(['official', 'platform']).optional(),
    sourceSlug: z.string().trim().min(1).max(200).optional(),
    taskId: id.optional(),
    providerKey: z.enum(platformProviderKeys).optional(),
    search: z.string().trim().min(1).max(200).optional(),
    companyIds: z.array(id).max(100).optional(),
    companySelectors: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
    statuses: z
      .array(z.enum(['active', 'stale', 'closed']))
      .max(3)
      .optional(),
    locations: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
    jobFamilies: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
    jobSubfamilies: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
    recruitmentCategory: z.enum(['internship', 'campus', 'social']).optional(),
    minimumScore: z.number().min(0).max(100).optional(),
    profileVersionId: id.optional(),
    sort: z.enum(['updated_desc', 'published_desc', 'score_desc']).default('published_desc'),
    direction: z.enum(['asc', 'desc']).default('desc'),
    page: z.number().int().positive().optional(),
    pageSize: z.number().int().min(1).max(100).optional(),
    cursor: z.string().max(1_000).optional(),
    limit: z.number().int().min(1).max(100).default(50),
  })
  .strict();

const cursorSchema = z.object({ sortValue: z.number(), id: z.uuidv7() }).strict();

/** 数据库查询结果对应的行结构。 */
interface QueryCursor {
  readonly sortValue: number;
  readonly id: string;
}

/** 数据库查询结果对应的行结构。 */
interface JobQueryRow {
  readonly id: string;
  readonly company_id: string;
  readonly company_name: string;
  readonly content_id: string | null;
  readonly title: string;
  readonly department: string | null;
  readonly job_family: string | null;
  readonly job_subfamily: string | null;
  readonly recruitment_category: 'internship' | 'campus' | 'social' | null;
  readonly locations_json: string;
  readonly status: 'active' | 'stale' | 'closed';
  readonly detail_url: string;
  readonly apply_url: string;
  readonly published_at: number | null;
  readonly updated_at: number;
  readonly score: number | null;
  readonly sort_value: number;
}

/** 数据库查询结果对应的行结构。 */
interface JobDetailRow extends JobQueryRow {
  readonly company_name: string;
  readonly source_id: string;
  readonly source_kind: 'official' | 'platform';
  readonly external_job_id: string;
  readonly employment_type: string | null;
  readonly experience_text: string | null;
  readonly education_text: string | null;
  readonly description: string;
  readonly first_seen_at: number;
  readonly last_seen_at: number;
  readonly closed_at: number | null;
}

/** 数据库查询结果对应的行结构。 */
function encodeCursor(cursor: QueryCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

/** 执行数据库结果的解析、转换或持久化辅助逻辑。 */
function decodeCursor(value: string): QueryCursor {
  const decoded: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  return cursorSchema.parse(decoded);
}

/** 执行数据库结果的解析、转换或持久化辅助逻辑。 */
function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

/** 执行数据库结果的解析、转换或持久化辅助逻辑。 */
function likePattern(value: string): string {
  return `%${value.replaceAll('!', '!!').replaceAll('%', '!%').replaceAll('_', '!_')}%`;
}

/** 执行职位列表、筛选、详情和全文替代查询。 */
export class SqliteJobQueryRepository implements JobQueryRepository {
  readonly #client: Database.Database;

  public constructor(
    client: Database.Database,
    private readonly scoreReader: JobScoreSnapshotReader,
  ) {
    this.#client = client;
  }

  /** 执行数据库组件对外暴露的操作。 */
  public query(input: JobQueryFilter): JobQueryPage {
    const filter = filterSchema.parse(input);
    const scoresAffectPage = filter.sort === 'score_desc' || filter.minimumScore !== undefined;
    const profileVersionId = filter.profileVersionId as
      Parameters<JobScoreSnapshotReader['scores']>[0] | undefined;
    if (scoresAffectPage && !profileVersionId) {
      throw new TypeError('Score sorting and filtering require profileVersionId.');
    }

    const innerConditions: string[] = [];
    const innerParameters: unknown[] = [];
    // 评分影响页面时在数据库内全局比较，不能先截取一页或物化画像全部评分。
    const scoreRelation =
      scoresAffectPage && profileVersionId
        ? this.scoreReader.relation(profileVersionId)
        : undefined;
    const scoreJoin = scoreRelation
      ? `LEFT JOIN (${scoreRelation.sql}) scores ON scores.content_id = j.content_id`
      : '';
    const selectParameters = scoreRelation?.parameters ?? [];

    // 1、先定位符合条件的来源，计数和关键词搜索不必为每个职位重复读取来源记录。
    const sourceFilters: string[] = [];
    if (filter.sourceKind) {
      sourceFilters.push('source_kind = ?');
      innerParameters.push(filter.sourceKind);
    }
    if (filter.providerKey) {
      sourceFilters.push('provider_key = ?');
      innerParameters.push(filter.providerKey);
    }
    if (filter.sourceSlug) {
      sourceFilters.push('slug = ?');
      innerParameters.push(filter.sourceSlug);
    }
    const byCategory =
      filter.recruitmentCategory && !filter.companyIds?.length && !filter.companySelectors?.length;
    const paged = filter.page !== undefined && !filter.cursor;
    const sharedSearch = paged && Boolean(filter.search);
    const scopeConditions: string[] = [];
    if (filter.recruitmentCategory) {
      scopeConditions.push('j.recruitment_category = ?');
      innerParameters.push(filter.recruitmentCategory);
    }
    if (filter.statuses && filter.statuses.length > 0) {
      scopeConditions.push(`j.status IN (${placeholders(filter.statuses.length)})`);
      innerParameters.push(...filter.statuses);
    }
    if (filter.companyIds && filter.companyIds.length > 0) {
      innerConditions.push(`j.company_id IN (${placeholders(filter.companyIds.length)})`);
      innerParameters.push(...filter.companyIds);
    }
    if (filter.companySelectors?.length) {
      // 1.a、名称匹配与来源条件共同过滤，允许同名但不同身份的公司，不做跨来源合并。
      innerConditions.push(
        `(${filter.companySelectors.map(() => `(company.id = ? OR lower(company.slug) = lower(?) OR lower(company.name) = lower(?) OR EXISTS (SELECT 1 FROM json_each(company.aliases_json) alias WHERE lower(alias.value) = lower(?)))`).join(' OR ')})`,
      );
      for (const selector of filter.companySelectors)
        innerParameters.push(selector, selector, selector, selector);
    }
    if (filter.taskId) {
      innerConditions.push(`j.id IN (${taskJobIdsSql})`);
      innerParameters.push(filter.taskId);
    }
    if (filter.locations && filter.locations.length > 0) {
      innerConditions.push(
        `EXISTS (SELECT 1 FROM json_each(j.locations_json) location
                 WHERE location.value IN (${placeholders(filter.locations.length)}))`,
      );
      innerParameters.push(...filter.locations);
    }
    if (filter.jobFamilies && filter.jobFamilies.length > 0) {
      innerConditions.push(
        `lower(COALESCE(j.job_family, '')) IN (${placeholders(filter.jobFamilies.length)})`,
      );
      innerParameters.push(...filter.jobFamilies.map((value) => value.toLowerCase()));
    }
    if (filter.jobSubfamilies && filter.jobSubfamilies.length > 0) {
      innerConditions.push(
        `lower(COALESCE(j.job_subfamily, '')) IN (${placeholders(filter.jobSubfamilies.length)})`,
      );
      innerParameters.push(...filter.jobSubfamilies.map((value) => value.toLowerCase()));
    }
    // 1.b、先排除结构化条件不符的职位，避免为无关行读取长描述及其溢出页。
    if (filter.search) {
      innerConditions.push(
        `(j.title LIKE ? ESCAPE '!'
          OR COALESCE(j.department, '') LIKE ? ESCAPE '!'
          OR j.description LIKE ? ESCAPE '!')`,
      );
      const pattern = likePattern(filter.search);
      innerParameters.push(pattern, pattern, pattern);
    }

    const sort = filter.sort;
    const sortColumn =
      sort === 'updated_desc' ? 'updated_at' : sort === 'published_desc' ? 'published_at' : 'score';
    // 升序反转排序键，沿用降序游标比较；空值低于所有有效键，同值按 ID 分页。
    const sortExpression =
      filter.direction === 'asc'
        ? `COALESCE(-${sortColumn}, -9007199254740992)`
        : `COALESCE(${sortColumn}, -1)`;
    const outerConditions: string[] = [];
    const outerParameters: unknown[] = [];
    if (filter.minimumScore !== undefined) {
      outerConditions.push('score >= ?');
      outerParameters.push(filter.minimumScore);
    }
    if (filter.cursor) {
      const cursor = decodeCursor(filter.cursor);
      outerConditions.push(`(${sortExpression} < ? OR (${sortExpression} = ? AND id > ?))`);
      outerParameters.push(cursor.sortValue, cursor.sortValue, cursor.id);
    }

    // 分类列表按发布日期翻页时先读职位索引，避免逐公司扫描后再全量排序。
    const publishedPage = byCategory && sort === 'published_desc' && filter.direction === 'desc';
    const companyJoin = publishedPage ? 'CROSS JOIN' : 'JOIN';
    const columns = `j.id, j.company_id, company.name AS company_name, j.content_id, j.title, j.department,
               j.job_family, j.job_subfamily, j.recruitment_category, j.locations_json,
               j.status, j.detail_url, j.apply_url, j.published_at, j.updated_at`;
    // 2、公司外键保证记录存在。只在按公司名称过滤或展示当前页时查询公司。
    const baseSql = (display: boolean): string => {
      const scope = [...scopeConditions];
      if (sourceFilters.length) {
        // 取发布时间页时顺着日期逐条核对来源，凑齐一页即停止。计数和搜索可按来源批量扫描。
        const source = sourceFilters.join(' AND ');
        scope.unshift(
          display && publishedPage
            ? `EXISTS (SELECT 1 FROM job_sources WHERE id=j.source_id AND ${source})`
            : `j.source_id IN (SELECT id FROM job_sources WHERE ${source})`,
        );
      }
      // 多个来源的职位交错存储。先从索引取行号，再按行号顺序读正文，减少随机读取。
      const conditions =
        byCategory && sharedSearch
          ? [
              `j.rowid IN (SELECT j.rowid FROM jobs j WHERE ${scope.join(' AND ')})`,
              ...innerConditions,
            ]
          : [...scope, ...innerConditions];
      return `
      FROM (
        SELECT ${display ? columns : 'j.id, j.published_at, j.updated_at'},
               ${scoresAffectPage ? 'scores.score' : 'NULL'} AS score
        FROM jobs j
        ${display || filter.companySelectors?.length ? `${companyJoin} companies company ON company.id = j.company_id` : ''}
        ${scoreJoin}
        ${conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''}
      ) query
      ${outerConditions.length > 0 ? `WHERE ${outerConditions.join(' AND ')}` : ''}`;
    };
    const requestedPage = filter.page ?? 1;
    const pageSize = filter.pageSize ?? filter.limit;
    let total =
      paged && !sharedSearch
        ? (this.#client
            .prepare<unknown[], { readonly total: number }>(
              `SELECT COUNT(*) AS total ${baseSql(false)}`,
            )
            .get(...selectParameters, ...innerParameters, ...outerParameters)?.total ?? 0)
        : undefined;
    let page =
      paged && total !== undefined
        ? Math.min(requestedPage, Math.max(1, Math.ceil(total / pageSize)))
        : requestedPage;
    const sql = `
      SELECT query.*, ${sortExpression} AS sort_value
      ${baseSql(true)}
      ORDER BY sort_value DESC, id ASC
      LIMIT ?${paged ? ' OFFSET ?' : ''}`;
    const limit = pageSize;
    const queryLimit = limit + 1;
    let rows = sharedSearch
      ? []
      : this.#client
          .prepare<unknown[], JobQueryRow>(sql)
          .all(
            ...selectParameters,
            ...innerParameters,
            ...outerParameters,
            queryLimit,
            ...(paged ? [(page - 1) * limit] : []),
          );
    // 1、关键词匹配只执行一次，临时表仅保留排序和定位所需的字段；翻页后再读取标题、链接等展示信息。
    if (sharedSearch) {
      const result = this.#client
        .prepare<unknown[], (JobQueryRow & { total: number }) | { id: null; total: number }>(
          `
        WITH matched AS MATERIALIZED (
          SELECT query.id, query.score, ${sortExpression} AS sort_value ${baseSql(false)}
        ), totals AS (SELECT COUNT(*) AS total FROM matched),
        page_rows AS (
          SELECT * FROM matched ORDER BY sort_value DESC, id ASC LIMIT ?
          OFFSET (SELECT MIN(?, MAX(0, (total - 1) / ?)) * ? FROM totals)
        )
        SELECT ${columns}, page_rows.score, page_rows.sort_value, totals.total
        FROM totals LEFT JOIN page_rows ON TRUE
        LEFT JOIN jobs j ON j.id = page_rows.id
        LEFT JOIN companies company ON company.id = j.company_id
        ORDER BY page_rows.sort_value DESC, page_rows.id ASC
      `,
        )
        .all(
          ...selectParameters,
          ...innerParameters,
          ...outerParameters,
          queryLimit,
          requestedPage - 1,
          pageSize,
          pageSize,
        );
      // 2、空集合仍返回计数行；剔除哨兵后沿用原有映射和游标规则。
      total = result[0]?.total ?? 0;
      page = Math.min(requestedPage, Math.max(1, Math.ceil(total / pageSize)));
      rows = result.filter((row) => row.id !== null);
    }
    const pageRows = rows.slice(0, limit);
    // 3、纯时间排序先确定页面；SQL 读取范围也限定在当前页，不读取再丢弃页外评分。
    const pageScores = new Map<string, number>();
    if (!scoresAffectPage && profileVersionId && pageRows.length > 0) {
      const pageContent = [
        ...new Set(pageRows.flatMap((row) => (row.content_id ? [row.content_id] : []))),
      ];
      for (const { jobRevisionId, totalScore } of this.scoreReader.scores(
        profileVersionId,
        pageContent,
      )) {
        pageScores.set(jobRevisionId, totalScore);
      }
    }
    const items: JobListItem[] = pageRows.map((row) => ({
      id: parseId(row.id, 'Job'),
      companyId: parseId(row.company_id, 'Company'),
      companyName: row.company_name,
      title: row.title,
      department: row.department,
      jobFamily: row.job_family,
      jobSubfamily: row.job_subfamily,
      recruitmentCategory: row.recruitment_category,
      locations: locationsSchema.parse(JSON.parse(row.locations_json) as unknown),
      status: row.status,
      detailUrl: row.detail_url,
      applyUrl: row.apply_url,
      publishedAt: row.published_at === null ? null : utcInstant(row.published_at),
      updatedAt: utcInstant(row.updated_at),
      score: scoreSchema.parse(
        row.score ?? (row.content_id ? (pageScores.get(row.content_id) ?? null) : null),
      ),
    }));
    const last = pageRows.at(-1);
    return {
      items,
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ sortValue: last.sort_value, id: last.id })
          : null,
      ...(paged && total !== undefined ? { total, page, pageSize: limit } : {}),
    };
  }

  /** 执行数据库组件对外暴露的操作。 */
  public get(
    jobId: Parameters<JobQueryRepository['get']>[0],
    profileVersionId?: Parameters<JobQueryRepository['get']>[1],
  ): JobDetail | null {
    const scoreRelation = profileVersionId
      ? this.scoreReader.relation(profileVersionId)
      : undefined;
    const scoreExpression = scoreRelation
      ? `(SELECT MAX(snapshot.score)
          FROM (${scoreRelation.sql}) snapshot
          JOIN ${currentJobContentSql} jr ON jr.id = snapshot.content_id
          WHERE jr.job_id = j.id)`
      : 'NULL';
    const row = this.#client
      .prepare<unknown[], JobDetailRow>(
        `
        SELECT j.id, j.company_id, company.name AS company_name, j.source_id, source.source_kind, j.content_id,
               j.external_job_id, j.title, j.department, j.job_family, j.job_subfamily, j.locations_json,
               j.employment_type, j.recruitment_category, j.experience_text, j.education_text, j.description,
               j.status, j.detail_url, j.apply_url, j.published_at, j.updated_at,
               j.first_seen_at, j.last_seen_at, j.closed_at,
               ${scoreExpression} AS score, j.updated_at AS sort_value
        FROM jobs j
        JOIN companies company ON company.id = j.company_id
        JOIN job_sources source ON source.id = j.source_id
        WHERE j.id = ?`,
      )
      .get(...(scoreRelation?.parameters ?? []), jobId);
    if (!row) return null;
    return {
      id: parseId(row.id, 'Job'),
      companyId: parseId(row.company_id, 'Company'),
      companyName: row.company_name,
      sourceId: parseId(row.source_id, 'JobSource'),
      sourceKind: row.source_kind,
      externalJobId: row.external_job_id,
      title: row.title,
      department: row.department,
      jobFamily: row.job_family,
      jobSubfamily: row.job_subfamily,
      locations: locationsSchema.parse(JSON.parse(row.locations_json) as unknown),
      employmentType: row.employment_type,
      recruitmentCategory: row.recruitment_category,
      experienceText: row.experience_text,
      educationText: row.education_text,
      description: row.description,
      status: row.status,
      detailUrl: row.detail_url,
      applyUrl: row.apply_url,
      publishedAt: row.published_at === null ? null : utcInstant(row.published_at),
      updatedAt: utcInstant(row.updated_at),
      score: scoreSchema.parse(row.score),
      firstSeenAt: utcInstant(row.first_seen_at),
      lastSeenAt: utcInstant(row.last_seen_at),
      closedAt: row.closed_at === null ? null : utcInstant(row.closed_at),
    };
  }
}

/** 执行数据库结果的解析、转换或持久化辅助逻辑。 */
interface CompanyRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
}

/** 提供公司名称与别名的只读查询。 */
export class SqliteCompanyLookupRepository implements CompanyLookupRepository {
  readonly #client: Database.Database;

  public constructor(client: Database.Database) {
    this.#client = client;
  }

  /** 执行数据库组件对外暴露的操作。 */
  public findBySelector(selector: string): CompanySummary | null {
    const normalized = selector.trim();
    if (!normalized) return null;
    const row = this.#client
      .prepare<unknown[], CompanyRow>(
        `SELECT id, slug, name FROM companies
         WHERE id = ? OR lower(slug) = lower(?) OR lower(name) = lower(?)
            OR EXISTS (SELECT 1 FROM json_each(companies.aliases_json) alias
                       WHERE lower(alias.value) = lower(?))
         LIMIT 1`,
      )
      .get(normalized, normalized, normalized, normalized);
    return row ? { id: parseId(row.id, 'Company'), slug: row.slug, name: row.name } : null;
  }
}
