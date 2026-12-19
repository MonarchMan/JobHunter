import { SourceError } from '@jobhunter/recruitment/source-contracts';

/** 两个入口属于同一校园协议，只有实习入口显式限定 INTERN。 */
export const huaweiCampusScopes = {
  'huawei.intern': { category: 'internship', recruitmentType: ['INTERN'] },
  'huawei.campus': { category: 'campus', recruitmentType: [] },
} as const;

/** 核对配置入口和实际着陆页，防止同域重定向丢失渠道条件。 */
export function assertHuaweiEntry(
  key: string,
  url: string,
): asserts key is keyof typeof huaweiCampusScopes {
  const entry = URL.parse(url);
  if (
    (key !== 'huawei.intern' && key !== 'huawei.campus') ||
    entry?.origin !== 'https://career.huawei.com' ||
    entry.pathname.replace(/\/$/u, '') !== '/cn/campus-recruitment-job-list'
  )
    throw new SourceError('parse_changed', '华为校园招聘入口与来源渠道不符。');
  const types = entry.searchParams.getAll('recruitmentType');
  const expected = huaweiCampusScopes[key].recruitmentType;
  if (types.length !== expected.length || types[0] !== expected[0])
    throw new SourceError('parse_changed', '华为校园招聘入口筛选与来源渠道不符。');
}

/** 总表同时包含实习和活动。未知场景或相互矛盾的标识不能作为空校招列表的依据。 */
function scenario(record: Record<string, unknown>): 'campus' | 'internship' | 'camp' | null {
  const { scenarioCode: code, scenarioName: name } = record;
  if (code == null && name == null) return null;
  const scenarios = [
    ['0', '应届生', 'campus'],
    ['1', '实习生', 'internship'],
    ['2', '夏令营/冬令营', 'camp'],
  ] as const;
  for (const [id, label, category] of scenarios) {
    if ((code == null || code === id || code === Number(id)) && (name == null || name === label))
      return category;
  }
  throw new SourceError('parse_changed', '华为职位场景未知或名称与编码冲突。');
}

/** 校园总表只消费应届生，实习由限定了 INTERN 的独立入口负责。 */
export function includeHuaweiGraduate(record: Record<string, unknown>): boolean {
  const category = scenario(record);
  if (!category) throw new SourceError('parse_changed', '华为校园总表缺少职位场景。');
  return category === 'campus';
}

/** 官网明确给出相反性质时整页不可信；「全职」本身不能说明是社招。 */
export function assertHuaweiCategory(
  category: 'internship' | 'campus',
  record: Record<string, unknown>,
): void {
  const actual = scenario(record);
  if ((actual ?? 'internship') !== category)
    throw new SourceError('parse_changed', '华为职位性质与招聘入口不符。');
  const labels = [
    record.scenarioName,
    record.recruitmentType,
    record.recruitTypeName,
    record.employmentType,
  ].flat();
  if (!actual && !labels.some((label) => typeof label === 'string' && label.trim()))
    labels.push(record.jobName);
  for (const label of labels) {
    if (typeof label !== 'string') continue;
    if (
      (category !== 'internship' && /实习|\bintern(?:ship)?\b/iu.test(label)) ||
      (category !== 'campus' && /校招|校园招聘|应届|\bcampus\b/iu.test(label)) ||
      /社招|社会招聘|^social$/iu.test(label.trim())
    )
      throw new SourceError('parse_changed', '华为职位性质与招聘入口不符。');
  }
}
