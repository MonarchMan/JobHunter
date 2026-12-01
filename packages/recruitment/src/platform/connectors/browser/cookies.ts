import { z } from 'zod';

/** 校验 CDP 返回的有界 Cookie 条目，仅供协议适配器使用。 */
export const cookieSchema = z.object({
  name: z.string(),
  value: z.string(),
  domain: z.string(),
  path: z.string(),
  secure: z.boolean(),
  expires: z.number(),
});

/** 浏览器会话 Cookie 只在适配器内存中使用。 */
export type BrowserCookie = Readonly<z.infer<typeof cookieSchema>>;
