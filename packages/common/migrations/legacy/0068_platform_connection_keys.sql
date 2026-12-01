-- 招聘模块按注册目录校验平台身份，存储层只约束稳定键格式和连接状态。
CREATE TABLE platform_connections_next (
  provider_key TEXT PRIMARY KEY NOT NULL CHECK (
    typeof(provider_key) = 'text'
    AND instr(provider_key, char(0)) = 0
    AND provider_key GLOB '[a-z0-9]*'
    AND provider_key NOT GLOB '*[^a-z0-9._-]*'
  ),
  generation INTEGER NOT NULL CHECK (generation >= 1),
  status TEXT NOT NULL CHECK (status IN ('disconnected','connected','available','unavailable','access_blocked','rate_limited')),
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
INSERT INTO platform_connections_next (provider_key, generation, status, updated_at)
SELECT provider_key, generation, status, updated_at FROM platform_connections;
--> statement-breakpoint
DROP TABLE platform_connections;
--> statement-breakpoint
ALTER TABLE platform_connections_next RENAME TO platform_connections;
