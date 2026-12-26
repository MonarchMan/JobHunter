import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';

/** 从同一夹具会话获取 CSRF 令牌及来源，供浏览器测试直接调用本地写接口。 */
export async function writeHeaders(request: APIRequestContext): Promise<Record<string, string>> {
  const response = await request.get('/api/csrf');
  const { data } = z
    .object({ data: z.object({ token: z.string().min(1) }) })
    .parse(await response.json());
  return { origin: new URL(response.url()).origin, 'x-jobhunter-csrf': data.token };
}
