import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

/** Web 应用的 Next.js 构建与运行配置。 */
const config: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  agentRules: false,
  // 默认的开发指示器覆盖窄屏「工作台」链接，错误仍会由 Next 的错误面板显示。
  devIndicators: false,
  poweredByHeader: false,
  reactStrictMode: true,
  // 保留迁移前的本地图片地址，新页面统一使用插件媒体键。
  rewrites() {
    return Promise.resolve([
      { source: '/assets/company-logos/:slug.jpg', destination: '/plugin-media/platform.:slug' },
      {
        source: '/assets/company-logos/:slug.:ext(ico|png|svg)',
        destination: '/plugin-media/company.:slug',
      },
    ]);
  },
};

/** 只在开发服务端复用 Node 安装的校验库，保留客户端打包、业务热更新与生产构建。 */
export default function webConfig(phase: string): NextConfig {
  return phase === PHASE_DEVELOPMENT_SERVER
    ? { ...config, serverExternalPackages: ['zod'] }
    : config;
}
