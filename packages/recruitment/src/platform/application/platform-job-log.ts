import type { PlatformListJob, PlatformProviderKey } from '../contracts/index.js';
import type { platformFilterReasons } from './platform-list-filter.js';

/** 只记录固定原因码，不附加具体筛选条件、详情响应或解析异常文本。 */
export type PlatformSkipReason =
  | 'missing_company'
  | 'duplicate'
  | 'job_paused'
  | 'detail_company_identity_unavailable'
  | 'detail_description_format'
  | (typeof platformFilterReasons)[number];

/** 原位置与候选对象同寿命，分词搜索只保留词序。 */
export interface PlatformRowPosition {
  readonly position: number;
  readonly keywordNumber: number;
  readonly batchNumber: number;
  readonly page: number;
}

/** 诊断只接受与平台公开职位编号相符的路径，不从页面地址或公司名推测职位。 */
const publicJobLinks: Record<PlatformProviderKey, (url: URL, id: string) => boolean> = {
  boss: (url, id) =>
    url.origin === 'https://www.zhipin.com' &&
    /^[\w~-]{1,512}$/.test(id) &&
    url.pathname === `/job_detail/${id}.html`,
  zhilian: (url, id) =>
    /^[\w-]{1,128}$/.test(id) &&
    ((url.origin === 'https://www.zhaopin.com' && url.pathname === `/jobdetail/${id}.htm`) ||
      (url.origin === 'https://xiaoyuan.zhaopin.com' && url.pathname === `/job/${id}`)),
  liepin: (url, id) => {
    if (url.origin !== 'https://www.liepin.com') return false;
    const match = /^(job|a|lptjob):([1-9]\d*)$/.exec(id);
    if (!match?.[1] || !match[2]) return false;
    return url.pathname === `/${match[1]}/${match[2]}${match[1] === 'lptjob' ? '' : '.shtml'}`;
  },
  // 专题入口由连接器用同条记录的 App 链接单独核验。日志中只允许该专题的公开页面。
  '51job': (url, id) =>
    /^\d+$/.test(id) &&
    ((url.origin === 'https://jobs.51job.com' &&
      /^\/(?:[\w-]+\/)*\d+\.html$/.test(url.pathname) &&
      url.pathname.endsWith(`/${id}.html`)) ||
      (url.origin === 'https://campus.51job.com' && /^\/[\w-]+\/job\.html$/.test(url.pathname))),
};

/** 对外仅投影四个公开字段，禁止展开可能带有正文、访问上下文或筛选依据的对象。 */
export function skippedJobFields(
  provider: PlatformProviderKey,
  job: PlatformListJob,
): Omit<PlatformListJob, 'sourceUrl'> & { detailUrl: string | null } {
  const { externalJobId, title, company, sourceUrl } = job;
  const url = sourceUrl && sourceUrl.length <= 4096 ? URL.parse(sourceUrl) : null;
  const detailUrl =
    url && !url.username && !url.password && publicJobLinks[provider](url, externalJobId)
      ? url.origin + url.pathname
      : null;
  return { externalJobId, title, company, detailUrl };
}
