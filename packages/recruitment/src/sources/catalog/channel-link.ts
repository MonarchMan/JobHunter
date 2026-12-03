import { z } from 'zod';

/** 用于人工查看的招聘活动。expiresAt 是停止展示的时刻，须显式包含时区。 */
export const channelLinkSchema = z
  .object({
    label: z.string().trim().min(1),
    url: z.url({ protocol: /^https?$/ }).refine((value) => {
      const url = URL.parse(value);
      return url !== null && !url.username && !url.password;
    }),
    expiresAt: z.iso.datetime({ offset: true }),
  })
  .strict();

/** 同一渠道按活动键替换链接，不同届别或批次可并存。 */
export type ChannelLinks = Readonly<Record<string, z.infer<typeof channelLinkSchema>>>;
