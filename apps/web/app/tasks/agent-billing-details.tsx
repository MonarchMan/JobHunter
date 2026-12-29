import { requestPriceDetail } from './request-price.js';
import { outputErrorLabels } from '@jobhunter/common/agent/errors';
import type { WebAgentRunSummary } from '@jobhunter/recruitment/contracts/web';
import type { ReactElement } from 'react';
import { DataTable } from '../components/lists/data-table.js';
import styles from '../components/lists/data-table.module.css';
import { TruncatedText } from '../components/lists/truncated-text.js';
import { ContextLink } from '../components/layout/context-navigation.js';
import { pricingHref } from '../../src/shared/context-navigation.js';

// 大批量请求详情共用同一时区格式，避免为每行重复初始化两次。
const requestTimeOptions = {
  timeZone: 'Asia/Shanghai',
  hour12: false,
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
} as const;
const requestTime = new Intl.DateTimeFormat('zh-CN', requestTimeOptions);
const requestDate = new Intl.DateTimeFormat('zh-CN', {
  ...requestTimeOptions,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});
const currencySymbols = { USD: '$', CNY: '¥' } as const;

/** 早期账单把纠正指令拼进了原因，仅合并可识别的引用错误，不展示内部路径。 */
function requestErrorText(reason: string): string {
  if (reason.startsWith('原文引用不匹配：')) {
    const issues = reason.match(
      /匹配到多个范围|前缀未找到|后缀未找到|字段为空|范围超过 240 字符|首尾顺序错误或重叠/gu,
    );
    if (!issues) return outputErrorLabels.evidence_mismatch;
    const groups = Map.groupBy(issues, (issue) => issue);
    return Array.from(
      groups,
      ([issue, matches]) => `${String(matches.length)} 处引用${issue}`,
    ).join('，');
  }
  if (reason.startsWith('输出校验未通过：') || reason.startsWith('Model output remains invalid:'))
    return reason.includes('Job analysis evidence is not present')
      ? outputErrorLabels.evidence_mismatch
      : outputErrorLabels.invalid_output;
  if (reason.startsWith('输出结构不符：')) return outputErrorLabels.schema_mismatch;
  if (reason.startsWith('JSON 解析失败：')) return outputErrorLabels.invalid_json;
  return reason;
}

/** 展示逐请求的用量与费用明细；每个单元格只展示一个值。 */
export function AgentBillingDetails({
  calls,
  agentId,
  hasReportedUsage,
  lastOutputFailure,
  normallySingleRequest = false,
}: Readonly<{
  calls: WebAgentRunSummary['billingCalls'];
  agentId: string;
  hasReportedUsage: boolean;
  lastOutputFailure?: string | null;
  normallySingleRequest?: boolean;
}>): ReactElement {
  if (!calls?.length)
    return (
      <p className="muted">
        {hasReportedUsage
          ? '此记录仅有汇总用量，缺少逐请求明细，无法还原真实请求次数。'
          : '此记录尚无模型请求明细。'}
      </p>
    );
  /** 区分未收到用量与有用量但缺价；已知金额保留六位小数。 */
  const money = (call: NonNullable<WebAgentRunSummary['billingCalls']>[number]): string => {
    if (call.totalCostMicros !== null)
      return `${currencySymbols[call.currency]}${(call.totalCostMicros / 1_000_000).toFixed(6)}`;
    const hasUsage = [
      call.inputTokens,
      call.outputTokens,
      call.uncachedInputTokens,
      call.cacheReadTokens,
      call.cacheWriteTokens,
    ].some((tokens) => tokens != null);
    return hasUsage ? '未定价' : '—';
  };
  return (
    <section aria-label="请求用量与费用">
      <h3>请求用量与费用</h3>
      <DataTable
        label="请求用量与费用"
        columns={['时间', '模型', '输入', '输出', '成本', '错误']}
        tableClassName={styles.compact}
      >
        {calls.map((call, index) => {
          const requestedAt = new Date(call.requestedAt);
          const transportReasons = {
            network: '网络连接失败。',
            timeout: '请求超时。',
            cancelled: '请求已取消或中断。',
            invalid_output: '响应格式无效。',
          };
          const reason =
            call.failureReason ??
            (call.transportError ? transportReasons[call.transportError] : null) ??
            (call.statusCode && call.statusCode >= 400
              ? `模型服务返回 HTTP ${String(call.statusCode)}。`
              : null) ??
            (index === calls.length - 1 && lastOutputFailure ? lastOutputFailure : null) ??
            (normallySingleRequest && index < calls.length - 1
              ? '历史请求未记录该次失败或纠正的具体原因。'
              : null);
          return (
            <tr key={index}>
              {/* 单元格只展示时分秒，完整日期时间悬停可见。 */}
              <td>
                <TruncatedText
                  value={requestTime.format(requestedAt)}
                  tooltip={requestDate.format(requestedAt)}
                />
              </td>
              <td className={styles.model}>{call.model}</td>
              <td>{call.inputTokens ?? '—'}</td>
              <td>{call.outputTokens ?? '—'}</td>
              <td title={requestPriceDetail(call)}>
                {money(call) === '未定价' &&
                call.precision === 'unpriced' &&
                (call.inputTokens ?? 0) +
                  (call.outputTokens ?? 0) +
                  (call.cacheReadTokens ?? 0) +
                  (call.cacheWriteTokens ?? 0) >
                  0 ? (
                  <ContextLink
                    href={pricingHref(call.provider, call.model)}
                    originParams={{ agent: agentId }}
                  >
                    未定价
                  </ContextLink>
                ) : (
                  money(call)
                )}
              </td>
              <td className={styles.requestError}>
                {reason ? <TruncatedText value={requestErrorText(reason)} /> : '—'}
              </td>
            </tr>
          );
        })}
      </DataTable>
    </section>
  );
}
