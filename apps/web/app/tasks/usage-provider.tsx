import type { ReactElement } from 'react';
import styles from './usage.module.css';

/** 域名对应服务运营方；同一供应商可以有多个官方 API 入口。 */
const providers = [
  {
    name: 'DeepSeek',
    icon: 'deepseek',
    hosts: ['api.deepseek.com', 'deepseek.com', 'www.deepseek.com'],
  },
  { name: '月之暗面', icon: 'kimi', hosts: ['api.moonshot.cn', 'api.moonshot.ai', 'api.kimi.com'] },
  { name: '智谱', icon: 'zhipu', hosts: ['open.bigmodel.cn', 'api.z.ai'] },
  {
    name: 'MiniMax',
    icon: 'minimax',
    hosts: ['api.minimaxi.com', 'api.minimax.cn', 'api.minimax.io'],
  },
  {
    name: '阿里云百炼',
    icon: 'qwen',
    hosts: ['dashscope.aliyuncs.com', 'dashscope-intl.aliyuncs.com', 'dashscope-us.aliyuncs.com'],
  },
  { name: 'OpenAI', icon: 'openai', hosts: ['api.openai.com'] },
  { name: 'Anthropic', icon: 'anthropic', hosts: ['api.anthropic.com'] },
];

/** 使用账本主机或完整 HTTP 地址识别官方入口，未知供应商沿用原始显示值。 */
export function UsageProvider({ provider }: { provider: string | undefined }): ReactElement {
  const value = provider?.trim() ?? '';
  const url = URL.parse(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  const brand = url && providers.find(({ hosts }) => hosts.includes(url.hostname));
  if (!brand) return <>{value || '—'}</>;
  return (
    <span className={styles.provider}>
      <img src={`/assets/model-providers/${brand.icon}.svg`} width={18} height={18} alt="" />
      {brand.name}
    </span>
  );
}
