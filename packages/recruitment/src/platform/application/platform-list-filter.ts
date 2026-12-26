import type { PlatformListFilters } from '../../contracts/profile-search.js';
import type { PlatformCandidate } from '../contracts/index.js';

/** 进度仅记录这四种原因，不投影用户设置的具体条件。 */
export const platformFilterReasons = [
  'blocked_company',
  'excluded_title',
  'recruitment_category',
  'salary',
] as const;

/** 全角字符与空白不应改变名单匹配结果，保留公司全称及其标点。 */
function normalize(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
}

/** 仅接受唯一、肯定的类别，工作年限、应届或全职标签本身不代表招聘类别。 */
function category(title: string): PlatformListFilters['recruitmentCategories'][number] | null {
  if (
    /(?:非|不招|不接受|无|转正|谢绝|拒绝|不限).{0,3}(?:实习|校招|社招|校园招聘|社会招聘)|(?:校招|社招|实习)不限/u.test(
      title,
    )
  )
    return null;
  const categories: PlatformListFilters['recruitmentCategories'][number][] = [];
  if (/实习|\bintern(?:ship)?\b/iu.test(title)) categories.push('internship');
  if (/校招|校园招聘/u.test(title)) categories.push('campus');
  if (/社招|社会招聘/u.test(title)) categories.push('social');
  return categories.length === 1 ? (categories[0] ?? null) : null;
}

/** 平台常用的月薪区间。按月计的额外薪数不影响月薪，其他周期和含糊单位保留待查。 */
function monthlySalary(raw: string): [number, number] | null {
  const salary = normalize(raw).replace(/[·•*×]\d{1,2}薪$/u, '');
  const range =
    /^(月薪)?(\d+(?:\.\d+)?)([k千万])?(?:[-~至–—](\d+(?:\.\d+)?)([k千万])?)?元?(\/月)?$/u.exec(
      salary,
    );
  if (!range) return null;
  const [, prefix, low, leftUnit, high, rightUnit, suffix] = range;
  // 单独写「万」可能是年包，仅有千元或明确月薪证据时再比较。
  if (!prefix && !suffix && !/[千k]/u.test(salary)) return null;
  if (high && leftUnit && !rightUnit) return null;
  const min = Math.round(Number(low) * multiplier(leftUnit ?? rightUnit));
  const max = high ? Math.round(Number(high) * multiplier(rightUnit)) : min;
  return min > 0 && max >= min && Number.isSafeInteger(max) ? [min, max] : null;
}

/** 将单端薪资单位转换为人民币元。 */
function multiplier(unit?: string): number {
  if (unit === '万') return 10_000;
  return unit ? 1000 : 1;
}

/** 只排除列表可以确定不匹配的职位，按固定优先级只返回一个原因。 */
export function platformFilterReason(
  candidate: Pick<PlatformCandidate, 'company' | 'title' | 'salary'>,
  filters?: PlatformListFilters,
): (typeof platformFilterReasons)[number] | null {
  if (!filters) return null;
  const company = normalize(candidate.company);
  if (company && filters.blockedCompanies.some((name) => normalize(name) === company))
    return 'blocked_company';
  const title = normalize(candidate.title);
  if (filters.excludedTitleTerms.some((word) => normalize(word) && title.includes(normalize(word))))
    return 'excluded_title';
  if (filters.recruitmentCategories.length) {
    const kind = category(candidate.title.normalize('NFKC'));
    if (kind && !filters.recruitmentCategories.includes(kind)) return 'recruitment_category';
  }
  const { minMonthlySalary: min, maxMonthlySalary: max } = filters;
  if (min !== null || max !== null) {
    const range = monthlySalary(candidate.salary);
    if (range && ((min !== null && range[1] < min) || (max !== null && range[0] > max)))
      return 'salary';
  }
  return null;
}
