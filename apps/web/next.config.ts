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

/** 开发服务端复用校验库，生产服务按需加载路由，避免全量预载与首个请求争用主线程。 */
export default function webConfig(phase: string): NextConfig {
  return phase === PHASE_DEVELOPMENT_SERVER
    ? { ...config, serverExternalPackages: ['zod'] }
    : { ...config, experimental: { preloadEntriesOnStart: false } };
}
