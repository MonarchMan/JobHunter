import { outputErrorLabels } from '@jobhunter/common/agent/errors';

export const jobStatusLabels = {
  active: '在招',
  stale: '待确认',
  closed: '已关闭',
} as const;

export const taskStatusLabels = {
  pending: '等待中',
  running: '执行中',
  succeeded: '已完成',
  failed: '失败',
  cancelled: '已取消',
} as const;

export const agentRunStatusLabels = {
  pending: '待处理',
  running: '执行中',
  succeeded: '已完成',
  failed: '失败',
  cancelled: '已取消',
} as const;

const agentPresentation: Readonly<
  Record<string, { label: string; normallySingleRequest: boolean }>
> = {
  'resume-profile': { label: '简历画像提取', normallySingleRequest: true },
  'resume-polish': { label: '简历润色', normallySingleRequest: true },
  'job-analysis': { label: '职位分析', normallySingleRequest: true },
  'ai.reply': { label: 'AI 对话', normallySingleRequest: true },
  'interview.community-research-configured-model': {
    label: '面经研究',
    normallySingleRequest: true,
  },
  'recruitment-mail.classify': { label: '招聘邮件分析', normallySingleRequest: true },
};

/** 已登记 Agent 展示业务名称，历史或未识别类型统一显示“未知”。 */
export function labelAgentKey(value: string): string {
  return agentPresentation[value]?.label ?? '未知';
}

/** 无工具的已登记 Agent 通常只发一次请求；未知或未来工具型 Agent 不推断失败。 */
export function agentNormallyUsesSingleRequest(value: string): boolean {
  return agentPresentation[value]?.normallySingleRequest ?? false;
}

const agentErrorCategoryLabels: Readonly<Record<string, string>> = {
  rate_limited: '请求频率受限',
  temporary: '临时错误',
  invalid_auth: '身份验证失败',
  invalid_request: '请求无效',
  content_rejected: '内容被拒绝',
  cancelled: '已取消',
  timeout: '请求超时',
  budget_exceeded: '调用预算超限',
  ...outputErrorLabels,
  tool_error: '工具调用失败',
  configuration: '配置错误',
  storage: '存储错误',
  cache_race_resolved: '缓存冲突已处理',
  unknown: '未知错误',
};

/** 将 Agent 错误分类转换为中文说明，未登记的分类统一显示其他错误。 */
export function labelAgentErrorCategory(value: string): string {
  return agentErrorCategoryLabels[value] ?? '其他错误';
}

export const supportStatusLabels = {
  supported: '已支持',
  experimental: '实验中',
  blocked: '已阻塞',
} as const;

export const syncRunStatusLabels = {
  pending: '待处理',
  running: '同步中',
  partial: '部分成功',
  succeeded: '同步成功',
  failed: '同步失败',
  cancelled: '已取消',
} as const;

export const coverageLabels = {
  complete: '完整覆盖',
  partial: '部分覆盖',
  unknown: '覆盖未知',
  none: '未采集',
} as const;

export const syncStatLabels = {
  discovered: '发现',
  restored: '恢复',
  created: '新增',
  updated: '更新',
  unchanged: '未变化',
  closed: '关闭',
  staled: '转为待确认',
  failed: '失败',
  revised: '修订',
  isolated: '解析隔离',
  filtered: '已过滤',
  skippedMissingOfficialBody: '官网正文为空',
} as const;

export function labelStatus(labels: Readonly<Record<string, string>>, value: string): string {
  return labels[value] ?? value;
}
