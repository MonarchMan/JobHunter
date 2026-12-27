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

/** 开发服务端由 Node 加载共享的第三方库，仍让 Next 跟踪工作区源码的热更新。 */
export default function webConfig(phase: string): NextConfig {
  if (phase === PHASE_DEVELOPMENT_SERVER)
    return {
      ...config,
      serverExternalPackages: ['zod', 'cron-parser', 'smol-toml'],
      // 服务端按路由重新加载变更模块，避免预热时为每个入口保留热替换依赖图。
      experimental: { turbopackServerFastRefresh: false },
    };
  const runId = process.env.JOBHUNTER_BROWSER_TEST_RUN_ID;
  return {
    ...config,
    experimental: { preloadEntriesOnStart: false },
    // 仅本轮专用构建能识别夹具标识，正式构建不接受运行时环境变量开启夹具。
    ...(runId && config.distDir === `.next-browser-fixture-${runId}`
      ? { compiler: { defineServer: { __BROWSER_FIXTURE_ID__: runId } } }
      : {}),
  };
}
