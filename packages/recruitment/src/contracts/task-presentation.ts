import { platformDefinitions, platformProviderKeys } from '../platform/contracts/catalog.js';

/** 搜索框与诊断接口共用的关键词长度上限。 */
export const taskSearchMaxLength = 100;

/** 后台任务的展示分组，独立于队列中的执行类型。 */
export const taskGroupLabels = {
  sourcing: '职位来源',
  matching: '职位匹配',
  resume: '简历处理',
  files: '文件操作',
  interview: '面试准备',
  mail: '邮件处理',
  maintenance: '系统维护',
  other: '其他',
} as const;

/** 页面与查询共用的分组标识。 */
export type TaskGroup = keyof typeof taskGroupLabels;

/** 只接受目录中的分组标识，旧链接可继续按执行类型筛选。 */
export function isTaskGroup(value: string): value is TaskGroup {
  return Object.hasOwn(taskGroupLabels, value);
}

const tasksByGroup: Readonly<Record<Exclude<TaskGroup, 'other'>, Record<string, string>>> = {
  sourcing: {
    'source.sync': '来源同步',
    'source.health-check': '来源健康检查',
    'source.job-detail': '职位详情同步',
    ...Object.fromEntries(
      platformProviderKeys.map((key) => [`platform.${key}`, platformDefinitions[key].taskLabel]),
    ),
  },
  matching: {
    'match.compute-revision': '职位匹配',
    'match.score-job': '手动职位评分',
    'match.score-batch': '批量职位评分',
  },
  resume: {
    'resume.profile.extract': '简历画像提取',
    'resume.polish': '简历润色',
    'resume.delete.confirmed': '简历删除',
  },
  files: {
    'resume.export.pdf@v1': '简历 PDF 导出',
    'resume.export.cleanup@v1': '简历导出文件清理',
    'resume.artifact.purge': '简历文件清理',
  },
  interview: {
    'ai.reply': 'AI 模拟面试',
    'interview.experience-research': '面经研究流程',
    'interview.experience-research.execute': '面经采集与导入',
  },
  mail: { 'mailbox.sync@v1': '邮箱同步' },
  maintenance: {
    'maintenance.backup': '本地数据备份与校验',
    'maintenance.cleanup': '系统数据清理',
    'maintenance.sqlite': '数据库空间整理',
    'platform.retention': '平台数据保留清理',
  },
};

const taskIdentities = new Map(
  Object.entries(tasksByGroup).flatMap(([group, entries]) =>
    Object.entries(entries).map(
      ([key, name]) => [key, { group: group as TaskGroup, name }] as const,
    ),
  ),
);

/** 查找任务的具体名称及所属分组，未登记的任务归入「其他」。 */
export function taskIdentity(type: string): { readonly group: TaskGroup; readonly name: string } {
  return taskIdentities.get(type) ?? { group: 'other', name: '其他后台任务' };
}

/** 查询「其他」时，调用方对全部已登记执行类型取补集。 */
export function taskGroupMembers(group: TaskGroup): readonly string[] {
  return group === 'other' ? [...taskIdentities.keys()] : Object.keys(tasksByGroup[group]);
}

/** 搜索复用任务名称和平台目录，平台身份也可用于职位关联。 */
export const taskSearchNames = Object.fromEntries<string>([
  ...[...taskIdentities].map(([key, { name }]) => [key, name] as const),
  ...platformProviderKeys.map((key) => {
    const { taskLabel, label } = platformDefinitions[key];
    return [`platform.${key}`, [taskLabel, label, key, '职位获取', '获取职位'].join('|')] as const;
  }),
]);
